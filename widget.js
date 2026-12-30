// 0roroger | Temporary Show — โชว์รูป/คลิปในกรอบโทรศัพท์ (แบบ ก+ข ที่เจ้าของเลือก 2026-12-30)
// - ขึ้น: ลอยจากล่าง + ขยายเล็ก→ใหญ่ + เบลอ→ชัด (0.72 วิ) · ลง: ลอยลง + หด + จาง (0.52 วิ)
// - โชว์อันอื่นตอนค้างอยู่: ไม่เอาโทรศัพท์ลง · ยืด/หดกรอบตามขนาดใหม่ · เปลี่ยนภาพ · นับเวลาใหม่
// - Dynamic Island บอกชื่อ + วงนับเวลา ค้างจนเหลือ 1.5 วิ แล้วหด ตามด้วยโทรศัพท์ลง
// - รูป = ตามที่ตั้ง (ปกติ 10 วิ) · คลิป = เล่นจนจบ
// คำสั่งจาก Stream Deck (ผ่าน OBS): window event "0roroger-temp-show" { action: "show", id } | { action: "hide" }
(function () {
  "use strict";
  const q = new URLSearchParams(location.search);
  if (q.get("demo") === "1") document.documentElement.classList.add("demo");
  if (q.get("dim") === "0") document.documentElement.classList.add("nodim");

  const ISLAND_TAIL = 1500;
  const SAFE = { h: 0.74, w: 0.6 }; // กรอบ (รวมขอบ) สูงไม่เกิน 74% กว้างไม่เกิน 60% ของจอ → อยู่กลางจอในเขตปลอดภัย
  const $ = (id) => document.getElementById(id);
  const phone = $("phone"), island = $("island"), dim = $("dim"), glare = $("glare"), ring = $("ring"), screen = $("screen");

  let assets = [];
  let media = null, cur = null, showing = false, token = 0;
  let timers = [], anims = [], ringAnim = null, floatAnim = null;

  // ---------- รายการ Asset (โหลดใหม่ทุก 60 วิ · เพิ่มไฟล์แล้วไม่ต้องรีเฟรช OBS) ----------
  async function loadAssets() {
    try {
      const r = await fetch(`assets.json?t=${Date.now()}`, { cache: "no-store" });
      if (r.ok) { const j = await r.json(); if (Array.isArray(j.assets)) assets = j.assets; }
    } catch (e) { /* ลองใหม่รอบหน้า */ }
    renderDemo();
  }
  loadAssets();
  setInterval(loadAssets, 60000);

  // ---------- ช่วย ----------
  const later = (ms, f) => timers.push(setTimeout(f, ms));
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  const run = (el, kf, o) => { const a = el.animate(kf, { fill: "both", ...o }); anims.push(a); return a; };

  function size(a) {
    const ar = (a.width || 9) / (a.height || 16);
    const maxH = 1080 * SAFE.h - 32, maxW = 1920 * SAFE.w - 32;
    let h = maxH, w = h * ar;
    if (w > maxW) { w = maxW; h = w / ar; }
    phone.style.setProperty("--w", Math.round(w) + "px");
    phone.style.setProperty("--h", Math.round(h) + "px");
  }

  // ข้อความ Island · แยกสีได้ด้วย titleParts: [{ text, color }] (ไม่มี = title สีขาวตามเดิม)
  function setTitle(a) {
    const el = $("title");
    el.textContent = "";
    if (!Array.isArray(a.titleParts) || !a.titleParts.length) { el.textContent = a.title || a.label || a.id; return; }
    for (const p of a.titleParts) {
      const s = document.createElement("span");
      s.textContent = p.text || "";
      if (p.color) s.style.color = p.color;
      el.appendChild(s);
    }
  }

  function makeMedia(a) {
    let el;
    if (a.type === "video") {
      el = document.createElement("video");
      el.playsInline = true; el.preload = "auto"; el.src = a.file;
      el.muted = !!a.muted; // คลิปมีเสียงก็เล่นเสียง (OBS: ติ๊ก Control audio via OBS ได้)
    } else {
      el = document.createElement("img");
      el.src = a.file; el.alt = a.title || "";
    }
    screen.insertBefore(el, glare);
    return el;
  }
  function play(el) {
    if (el.tagName !== "VIDEO") return;
    el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
  }
  function lengthOf(a, el) {
    return new Promise((res) => {
      if (a.type !== "video") return res(Math.max(2, Number(a.seconds) || 10) * 1000);
      const done = () => res(Math.max(2000, (el.duration || Number(a.seconds) || 10) * 1000));
      el.readyState >= 1 ? done() : el.addEventListener("loadedmetadata", done, { once: true });
      setTimeout(done, 4000); // ไฟล์โหลดช้า: ใช้ค่าที่ตั้งไว้
    });
  }

  // ---------- นับเวลา: Island ค้างจนเหลือ 1.5 วิ → หด → โทรศัพท์ลง ----------
  function startClock(a, el, islandAt) {
    const my = ++token;
    later(islandAt, () => island.classList.add("big"));
    lengthOf(a, el).then((ms) => {
      if (my !== token) return;
      if (ringAnim) ringAnim.cancel();
      ringAnim = ring.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 75.4 }], { duration: ms, fill: "both", easing: "linear" });
      later(Math.max(islandAt + 800, ms - ISLAND_TAIL), () => island.classList.remove("big"));
      later(ms, hide);
    });
  }

  // ---------- โชว์ ----------
  function show(id) {
    const a = assets.find((x) => x.id === id);
    if (!a) return console.warn("ไม่พบ Asset", id);
    if (showing) return swap(a);
    clearTimers(); anims.forEach((x) => x.cancel()); anims = [];
    if (floatAnim) floatAnim.cancel();
    island.classList.remove("big");
    if (media) media.remove();
    media = makeMedia(a); play(media);
    cur = a; showing = true;
    setTitle(a);
    size(a);
    dim.classList.add("on");
    run(phone, [
      { opacity: 0, transform: "translateY(240px) scale(.62)", filter: "blur(10px)" },
      { opacity: 1, transform: "translateY(-10px) scale(1.025)", filter: "blur(0)", offset: .68 },
      { opacity: 1, transform: "translateY(3px) scale(.995)", offset: .86 },
      { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" },
    ], { duration: 720, easing: "cubic-bezier(.25,.8,.35,1)" });
    run(media, [{ transform: "scale(1.08)", opacity: .4 }, { transform: "scale(1)", opacity: 1 }], { duration: 800, delay: 120, easing: "cubic-bezier(.3,.8,.3,1)" });
    later(820, () => run(glare, [{ transform: "translateX(-80%)" }, { transform: "translateX(80%)" }], { duration: 900, easing: "cubic-bezier(.4,0,.2,1)" }));
    later(1000, () => { floatAnim = screen.animate([{ transform: "translateY(0)" }, { transform: "translateY(-3px)" }, { transform: "translateY(0)" }], { duration: 3200, iterations: Infinity, easing: "ease-in-out" }); });
    startClock(a, media, 650);
  }

  // โทรศัพท์ค้างอยู่ → ยืด/หดกรอบ + เปลี่ยนภาพ (รูป↔คลิป) + นับเวลาใหม่
  function swap(a) {
    clearTimers();
    if (ringAnim) ringAnim.cancel();
    island.classList.remove("big");
    phone.classList.add("morph");
    size(a);
    const old = media;
    media = makeMedia(a); play(media);
    cur = a;
    if (old) {
      old.style.zIndex = 1;
      old.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.92)", filter: "blur(6px)" }], { duration: 380, easing: "ease-in", fill: "forwards" })
        .onfinish = () => { if (old.pause) old.pause(); old.remove(); };
    }
    media.animate([{ opacity: 0, transform: "scale(1.12)", filter: "blur(8px)" }, { opacity: 1, transform: "scale(1)", filter: "blur(0)" }], { duration: 620, delay: 140, easing: "cubic-bezier(.25,.8,.35,1)", fill: "backwards" });
    setTitle(a);
    later(700, () => phone.classList.remove("morph"));
    startClock(a, media, 260);
  }

  function hide() {
    if (!showing) return;
    showing = false; token++;
    clearTimers();
    island.classList.remove("big");
    if (floatAnim) floatAnim.cancel();
    dim.classList.remove("on");
    const el = media;
    run(phone, [{ opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" }, { opacity: 1, transform: "translateY(-8px) scale(1.02)", offset: .2 }, { opacity: 0, transform: "translateY(200px) scale(.7)", filter: "blur(8px)" }],
      { duration: 520, easing: "cubic-bezier(.5,0,.75,0)" }).onfinish = () => { if (!showing && el) { if (el.pause) el.pause(); el.remove(); if (media === el) media = null; } };
    cur = null;
  }

  // ---------- คำสั่งจาก Stream Deck (OBS ส่งให้ทุก Browser Source) ----------
  window.addEventListener("0roroger-temp-show", (e) => {
    const d = (e && e.detail) || {};
    if (d.action === "show" && d.id) {
      // รายการยังโหลดไม่ทัน (เพิ่งเพิ่ม Asset) → โหลดใหม่แล้วโชว์
      if (!assets.some((x) => x.id === d.id)) loadAssets().then(() => show(d.id));
      else show(String(d.id));
    } else if (d.action === "hide") hide();
  });

  // ---------- หน้าทดลอง ?demo=1 ----------
  function renderDemo() {
    const box = $("demo");
    if (!document.documentElement.classList.contains("demo")) return;
    box.replaceChildren(...assets.map((a) => { const b = document.createElement("button"); b.textContent = "▶ " + (a.label || a.id); b.onclick = () => show(a.id); return b; }));
    const h = document.createElement("button"); h.textContent = "■ เอาลง"; h.onclick = hide; box.appendChild(h);
  }
})();
