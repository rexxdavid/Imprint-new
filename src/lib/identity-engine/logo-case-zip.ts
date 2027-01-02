// ZIP32 stored entries. PNGs already carry compressed pixel data. Keep each
// source file byte-for-byte intact, with standard UTF-8 names and CRC-32.
const crcTable=Uint32Array.from({length:256},(_,index)=>{
  let crc=index;
  for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  return crc>>>0;
});
export function crc32(data:Uint8Array) {
  let crc=0xffffffff;
  for(let i=0;i<data.length;i++)crc=(crc>>>8)^crcTable[(crc^data[i])&255];
  return (crc^0xffffffff)>>>0;
}

function pathBytes(input:string,files:Set<string>,folders:Set<string>) {
  const name=input.normalize("NFC");
  const parts=name.normalize("NFKC").toLowerCase().split("/");
  if(!name || parts.length!==name.split("/").length || parts.some(p=>
      !/^[\p{L}\p{N} _.,()&\p{M}-]+$/u.test(p) || /^[. ]|[. ]$/.test(p) ||
      /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\s*\.|$)/.test(p)))
    throw new Error("Use safe file and folder names in the case study archive.");
  const path=parts.join("/");
  if(files.has(path) || folders.has(path))throw new Error("Duplicate archive filename.");
  for(let i=1;i<parts.length;i++){
    const folder=parts.slice(0,i).join("/");
    if(files.has(folder))throw new Error("Conflicting archive folder and filename.");
    folders.add(folder);
  }
  files.add(path);
  const result=new TextEncoder().encode(name);
  if(result.length>=0xffff)throw new Error("Archive filename is too long.");
  return result;
}

export function caseZip(files:{name:string;data:string|Uint8Array}[]):Blob {
  const large="This study is too large for a single ZIP. Download the individual assets.";
  if(!files.length)throw new Error("Select at least one file to download.");
  if(files.length>=0xffff)throw new Error(large);
  const names=new Set<string>(),folders=new Set<string>();
  const local:BlobPart[]=[],central:BlobPart[]=[];
  let offset=0,directorySize=0;
  for(const file of files) {
    const name=pathBytes(file.name,names,folders);
    const bytes=typeof file.data==="string" ? new TextEncoder().encode(file.data) : new Uint8Array(file.data);
    const size=bytes.byteLength;
    if(offset+30+name.length+size>=0xffffffff)throw new Error(large);
    const header=new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true); // local file header
    header.setUint16(4,20,true); // ZIP 2.0
    header.setUint16(6,0x0800,true); // UTF-8
    header.setUint16(12,0x21,true); // 1980-01-01, event timestamps live in the record
    header.setUint32(14,crc32(bytes),true);
    header.setUint32(18,size,true);
    header.setUint32(22,size,true);
    header.setUint16(26,name.length,true);
    local.push(header.buffer,name,bytes);

    const entry=new DataView(new ArrayBuffer(46));
    entry.setUint32(0,0x02014b50,true);
    entry.setUint16(4,20,true);
    new Uint8Array(entry.buffer,6,24).set(new Uint8Array(header.buffer,4,24));
    entry.setUint32(42,offset,true);
    central.push(entry.buffer,name);
    directorySize+=46+name.byteLength;
    offset+=30+name.byteLength+size;
  }
  if(directorySize+offset+22>=0xffffffff)throw new Error(large);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,files.length,true);
  end.setUint16(10,files.length,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  return new Blob([...local,...central,end.buffer],{type:"application/zip"});
}
