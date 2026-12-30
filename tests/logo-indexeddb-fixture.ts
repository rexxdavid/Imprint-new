import assert from "node:assert/strict";
import type {TestContext} from "node:test";

type Row={id:string;revision:number;iv:Uint8Array;encrypted:ArrayBuffer};
type RequestStub={result?:unknown;onsuccess?:()=>void};

// A tiny asynchronous storage double. The app still uses real Web Crypto.
export function mockIndexedDB(t:TestContext) {
  const empty=()=>({index:new Map<string,Row>(),records:new Map<string,Row>()});
  const rows=empty();
  const databases=new Map([["imprint-logo-cases-v1",rows]]);
  const database=(rows:ReturnType<typeof empty>)=>({
    close(){},
    transaction(){
      const tx={
        onabort:undefined as undefined|(()=>void),
        oncomplete:undefined as undefined|(()=>void),
        aborted:false,
        abort(){this.aborted=true;this.onabort?.();},
        objectStore(name:keyof typeof rows){
          const table=rows[name];
          function read(value:()=>unknown) {
            const req:RequestStub={};
            queueMicrotask(()=>{
              req.result=structuredClone(value());
              req.onsuccess?.();
              if(!tx.aborted)tx.oncomplete?.();
            });
            return req;
          }
          return {
            get:(id:string)=>read(()=>table.get(id)),
            getAll:()=>read(()=>[...table.values()]),
            add:(row:Row)=>{assert.ok(!table.has(row.id));table.set(row.id,structuredClone(row));},
            put:(row:Row)=>table.set(row.id,structuredClone(row)),
          };
        },
      };
      return tx;
    },
  });
  const original=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{
    async databases(){return [...databases.keys()].map(name=>({name,version:1}));},
    open(name:string){
      if(!databases.has(name))databases.set(name,empty());
      const req:RequestStub={result:database(databases.get(name)!)};
      queueMicrotask(()=>req.onsuccess?.());
      return req;
    },
  }});
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,"indexedDB",original);
    else Reflect.deleteProperty(globalThis,"indexedDB");
  });
  return {rows,databases};
}
