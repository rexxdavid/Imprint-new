// Evaluated in a browser after reaching Ava with the optional contact fields.
// Never submit this form or provision a session in a layout test.
module.exports = async function checkWelcomeLayout() {
  const get = id => document.querySelector('[data-testid="'+id+'"]');
  const welcome = get("ava-welcome"), pane = get("ava-welcome-details");
  const submit = get("ava-start"), name = get("ava-name"), email = get("ava-email");
  const problems = [];
  const check = (ok, message) => { if (!ok) problems.push(message); };
  const box = el => el.getBoundingClientRect();
  await document.fonts.ready;
  await Promise.all(welcome.getAnimations({subtree:true})
    .filter(anim => Number.isFinite(anim.effect.getComputedTiming().endTime))
    .map(anim => anim.finished.catch(()=>{})));
  check(submit.form && submit.form===name.form && submit.form===email.form && submit.type==="submit", "form link");
  check(!name.required && !email.required && email.type==="email", "optional fields");
  const sphere = get("ava-presence"), title = document.getElementById("ava-title");
  const role = title.nextElementSibling;
  if (innerWidth > 760) {
    check(box(sphere).right <= box(title).left && box(submit).left >= box(sphere).right, "desktop columns");
    return problems;
  }
  const fixed = [sphere,title,role,submit];
  const tops = fixed.map(el=>box(el).top);
  check(inside(sphere) && inside(title) && inside(role), "visible greeting");
  check(box(role).bottom <= box(pane).top+1 && box(pane).bottom <= box(submit).top+1, "separate scrolling pane");
  check(inside(submit) && innerHeight-box(submit).bottom <= 40, "bottom action");
  check(box(pane).height >= 48, "room for a focused input");
  check(!welcome.innerText.includes("2 extra minutes") && !welcome.innerText.includes("Resume your earlier interview"), "extra copy");
  check(document.documentElement.scrollHeight <= innerHeight + 1, "whole page scroll");
  check(pane.contains(name) && pane.contains(email), "fields inside pane");
  const max = pane.scrollHeight-pane.clientHeight;
  if (innerHeight <= 680) check(max>0, "short screen should scroll");
  pane.scrollTop = max;
  const note = document.getElementById("ava-contact-note");
  check(box(note).bottom <= box(pane).bottom+1 && box(note).top >= box(pane).top-1, "note reachable");
  check(pane.scrollTop >= max-1 && !window.scrollY, "local scroll");
  check(fixed.every((el,i)=>Math.abs(box(el).top-tops[i])<1), "greeting or action moved");
  pane.scrollTop = 0;
  return problems;
  function inside(el) { const r=box(el); return r.width>0 && r.height>0 && r.top>=-1 && r.bottom<=innerHeight+1; }
};
