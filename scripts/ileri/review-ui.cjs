// Offline React integration. Use the same local jsdom and transport as voice-ui.cjs.
const {test,before}=require("node:test");
const assert=require("node:assert/strict");
const {boot,mountAva,wait,until}=require("./ava-dom.cjs");
const {initialMemory}=require("../../src/lib/ava-supervisor.ts");
const {reassessInterview,nextReviewQuestion,answerReviewQuestion}=require("../../src/lib/ava-reassessment.ts");
const {closingCorrections}=require("../../src/lib/ava-closing-review.ts");

before(boot);
for(const [brand,product,width] of [["Ìlérí","body oil and balm",390],["Dawnfold","coffee beans and drip bags",1440]]){
  test(brand+" • review, correct twice, refresh, check gaps without a public search ("+width+"px)",async t=>{
    const state={
      revision:5,mode:"write",semantic:true,audio:false,liveInterview:true,voiceAvailable:false,
      expiresAt:new Date(Date.now()+60000),hardEndsAt:new Date(Date.now()+180000),receipts:[],
      spoken:{},busy:false,memory:initialMemory(),
    };
    state.memory.turns=[{id:1,mode:"write",focus:"offer",question:"What do people buy from you?",
      answer:"We sell goods.",assessment:[],reviewRequired:true}];
    state.memory.question="Who buys from you?";
    const actions=[];
    const transport=async(url,req)=>{
      assert.equal(url,"/api/sessions/current/ava");
      if(req.method==="POST"){
        const {action,revision,turn,answer,field}=JSON.parse(req.body);
        assert.equal(revision,state.revision);
        actions.push(action);
        if(action==="finish")state.memory={...state.memory,done:true,question:"",focus:""};
        else if(action==="editAnswer")state.memory=reassessInterview(state.memory,{turn,answer});
        else if(action==="reassess")state.memory=reassessInterview(state.memory);
        else if(action==="clarify")state.memory=answerReviewQuestion(state.memory,field,answer);
        else assert.fail(action);
        state.revision++;
        state.reviewQuestion=nextReviewQuestion(state.memory);
        state.corrections=closingCorrections(state.memory);
      }
      return Response.json({state});
    };
    const {w,get}=mountAva(t,transport);
    Object.defineProperty(w,"innerWidth",{value:width});
    const query=selector=>w.document.querySelector(selector);
    const type=(input,value)=>{
      Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,"value").set.call(input,value);
      input.dispatchEvent(new w.Event("input",{bubbles:true}));
    };
    const founder=()=>assert.doesNotMatch(w.document.body.textContent,/coverage|open question|discovery areas|Your brand starts here|interrupted|\/22|%/i);
    w.renderAva(1);
    await until(()=>get("review"));
    get("review").click();
    await until(()=>get("closing"));
    assert.ok(get("answer-review"));
    assert.match(get("answer-review").textContent,/What do people buy from you\?/);
    assert.match(get("answer-review").textContent,/Start research/);
    founder();
    for(const text of ["We sell handmade goods.","We sell "+product+"."]){
      query('[data-testid="review-offer"]').click();
      await until(()=>query("dialog[open]"));
      type(query('[data-testid="review-input"]'),text);
      await wait();
      query('[data-testid="review-save"]').click();
      await until(()=>!query("dialog[open]"));
      assert.equal(query('[data-testid="review-row-value"]').textContent,text);
      founder();
    }
    w.renderAva(2);
    await until(()=>get("closing")&&query('[data-testid="review-next"]'));
    assert.equal(query('[data-testid="review-row-value"]').textContent,"We sell "+product+".");
    query('[data-testid="review-next"]').click();
    await until(()=>get("quick-check"));
    assert.equal(w.document.querySelectorAll("textarea").length,1);
    assert.equal(state.reviewQuestion.field,"audience");
    type(query("textarea"),"Busy office workers in Lagos.");
    await wait();
    const button=text=>[...get("quick-check").querySelectorAll("button")].find(e=>e.textContent.includes(text));
    button("Continue").click();
    await until(()=>get("quick-check")?.textContent.includes("hard"));
    button("Leave open").click();
    await until(()=>state.reviewQuestion?.field==="difference"&&get("quick-check")?.textContent.includes("come back"));
    type(query("textarea"),"We hand pack every order.");
    await wait();
    button("Continue").click();
    await until(()=>get("range"));
    founder();
    assert.deepEqual(actions,["finish","editAnswer","editAnswer","reassess","clarify","clarify","clarify"]);
    assert.deepEqual(state.memory.review.passed,["need"]);
    assert.equal(state.memory.topUp.length,2);
    assert.equal(state.memory.review.previous[0].answer,"We sell goods.");
    assert.equal(w.document.querySelectorAll('[data-testid="ava-show-dna"]').length,0);
  });
}
