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
  if (innerWidth > 760 && (innerWidth > 960 || innerHeight > 510)) {
    check(box(sphere).right <= box(title).left && box(submit).left >= box(sphere).right, "desktop columns");
    return problems;
  }
  const fixed = [sphere,title,role,submit];
  check(getComputedStyle(welcome).position === "fixed", "welcome must stay in the viewport");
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
  for (const field of [email,name]) {
    field.focus({preventScroll:true});
    check(box(field).bottom<=box(pane).bottom+1 && box(field).top>=box(pane).top-1, "focused field clipped");
    check(fixed.every((el,i)=>Math.abs(box(el).top-tops[i])<1) && !window.scrollY, "field focus moved the frame");
  }
  name.blur();
  pane.scrollTop = 0;
  // Phone keyboards can move the visual viewport while the layout viewport
  // keeps its original size. This harness uses an isolated browser page.
  const viewport = window.visualViewport;
  if (viewport && innerWidth <= 480 && innerHeight >= 568) {
    const top = 65, height = innerWidth <= 320 ? 268 : 395;
    const original = ["height","offsetTop"].map(key=>[key,Object.getOwnPropertyDescriptor(viewport,key)]);
    try {
      Object.defineProperties(viewport,{
        height:{value:height,configurable:true},
        offsetTop:{value:top,configurable:true},
      });
      viewport.dispatchEvent(new Event("resize"));
      viewport.dispatchEvent(new Event("scroll"));
      const pinned = fixed.map(el=>box(el).top);
      const inset = top + height - box(submit).bottom;
      check(box(sphere).top >= top-1 && box(role).bottom <= box(pane).top+1 && inset >= -1 && inset <= 40, "keyboard frame");
      for (const field of [email,name]) {
        field.focus({preventScroll:true});
        check(box(field).top >= box(pane).top-1 && box(field).bottom <= box(pane).bottom+1, "keyboard field clipped");
        check(fixed.every((el,i)=>Math.abs(box(el).top-pinned[i])<1), "keyboard focus moved the frame");
      }
    } finally {
      name.blur();
      for (const [key,descriptor] of original) {
        if (descriptor) Object.defineProperty(viewport,key,descriptor);
        else delete viewport[key];
      }
      viewport.dispatchEvent(new Event("resize"));
      pane.scrollTop = 0;
    }
    check(fixed.every((el,i)=>Math.abs(box(el).top-tops[i])<1), "frame did not recover after keyboard dismissal");
  }
  return problems;
  function inside(el) { const r=box(el); return r.width>0 && r.height>0 && r.top>=-1 && r.bottom<=innerHeight+1; }
};
