# -*- coding: utf-8 -*-
"""Real browser run of the PetitMaker rea replica (C:/谷地工坊rea/index.html) over Chrome CDP.
Records state snapshots, timings, console errors and screenshots for every phase.
"""
import sys, os, json, time, base64, tempfile, subprocess, shutil
sys.stdout.reconfigure(encoding="utf-8")

SKILL_SCRIPTS = r"C:\Users\endTree\AppData\Local\DoubaoWork\User Data\Default\.doubaowork\agent_mode\workspace\.skills\html\scripts"
sys.path.insert(0, SKILL_SCRIPTS)
import shot  # noqa: E402

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PAGE = "file:///C:/%E8%B0%B7%E5%9C%B0%E5%B7%A5%E5%9D%8Area/index.html"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rea-run")
os.makedirs(OUT, exist_ok=True)

W, H = 1440, 900
port = shot._pick_free_port()
profile = tempfile.mkdtemp(prefix="rea_run_")
proc = subprocess.Popen(
    [CHROME, "--headless=new", "--force-device-scale-factor=1", "--no-first-run", "--disable-extensions",
     "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
     f"--window-size={W},{H}", f"--remote-debugging-port={port}", f"--user-data-dir={profile}", "about:blank"],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)

console_errors = []
failed_requests = []
T0 = time.time()


def log(*a):
    print("[%6.1fs]" % (time.time() - T0), *a, flush=True)


def handle_event(ev):
    if not ev:
        return
    m = ev.get("method")
    p = ev.get("params") or {}
    if m == "Runtime.consoleAPICalled" and p.get("type") in ("error", "assert"):
        parts = [str(x.get("value") if x.get("value") is not None else x.get("description") or "") for x in (p.get("args") or [])]
        console_errors.append({"type": "console.error", "text": " ".join(parts)[:400], "at": round(time.time() - T0, 2)})
    elif m == "Runtime.exceptionThrown":
        det = p.get("exceptionDetails") or {}
        exc = det.get("exception") or {}
        console_errors.append({"type": "pageerror", "text": str(exc.get("description") or exc.get("value") or det.get("text") or "")[:400], "at": round(time.time() - T0, 2)})
    elif m == "Log.entryAdded":
        e = p.get("entry") or {}
        if e.get("level") == "error":
            console_errors.append({"type": "log.error", "text": str(e.get("text") or "")[:400], "at": round(time.time() - T0, 2)})
    elif m == "Network.loadingFailed":
        failed_requests.append({"type": p.get("type"), "err": p.get("errorText")})


def drain():
    if not hasattr(drain, "ws"):
        return
    ws = drain.ws
    try:
        for ev in ws._events:
            handle_event(ev)
        ws._events.clear()
    except Exception:
        pass


ws_url = shot._cdp_wait_target(port, timeout=12.0)
ws = shot._WSClient(ws_url)
ws.__enter__()
drain.ws = ws
ws.call("Page.enable")
ws.call("Runtime.enable")
ws.call("Log.enable")
ws.call("Network.enable")
ws.call("Emulation.setDeviceMetricsOverride", {"width": W, "height": H, "deviceScaleFactor": 1, "mobile": False})


def ev(expr, timeout=30.0):
    r = ws.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True}, timeout=timeout)
    drain()
    res = r.get("result") or {}
    if res.get("exceptionDetails"):
        det = res["exceptionDetails"]
        raise RuntimeError("JS exception: " + json.dumps(det, ensure_ascii=False)[:600])
    return (res.get("result") or {}).get("value")


def screenshot(name):
    r = ws.call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": False}, timeout=20.0)
    drain()
    data = base64.b64decode((r.get("result") or {})["data"])
    path = os.path.join(OUT, name)
    with open(path, "wb") as f:
        f.write(data)
    log("screenshot", name, len(data), "bytes")
    return path


SNAP_JS = r"""
(() => {
  const P = window.Panel;
  if (!P) return { status: 'no-panel' };
  const S = P.state; const a = S.active;
  if (!a) return { status: 'none' };
  const tr = (a.trace || []).map(x => (x && typeof x === 'object') ? ((x.label || '') + ' · ' + (x.meta || '')) : String(x));
  return {
    status: a.status, stageIdx: a.stageIdx || 0,
    plan: a.plan ? {
      title: a.plan.title || '', summary: a.plan.summary || '',
      stages: (a.plan.stages || []).map(s => ({ label: s.label || '', kind: s.kind || '', ops: (s.ops || s.steps || []).length, checkpoint: !!s.checkpoint })),
      keys: Object.keys(a.plan)
    } : null,
    dry: a.dry ? { changes: a.dry.changes, refused: (a.dry.refused || []).length } : null,
    changeCount: a.changeCount || 0, results: (a.results || []).length,
    trace: tr,
    receipt: a.receipt ? (typeof a.receipt === 'string' ? a.receipt.slice(0, 800) : JSON.stringify(a.receipt).slice(0, 800)) : null,
    receiptKeys: a.receipt && typeof a.receipt === 'object' ? Object.keys(a.receipt) : null,
    undone: !!a.undone, undoneList: (a.undoneList || []).length,
    error: a.error ? (a.error.kind || a.error.message || String(a.error)) : null,
    childProgress: a.childProgress || null,
    helperRoster: a.helperRoster ? Object.keys(a.helperRoster).length : 0,
    leadRoster: a.leadRoster ? Object.keys(a.leadRoster).length : 0,
    order: a.order ? String(a.order).slice(0, 140) : null,
    lock: a.lock || null, startedAt: a.startedAt || null, endedAt: a.endedAt || null,
    flipped: !!a.flipped
  };
})()
"""


def snap():
    return ev(SNAP_JS)


def click(act):
    js = "(() => { const b = document.querySelector('[data-act=\"%s\"]'); if (!b) return false; b.click(); return true; })()" % act
    ok = ev(js)
    drain()
    return ok


def send(text):
    js = "(() => { const ta = document.getElementById('composer'); if (!ta) return 'no-composer'; ta.value = %s; ta.dispatchEvent(new Event('input', {bubbles: true})); const b = document.getElementById('sendBtn'); if (!b) return 'no-send'; b.click(); return 'sent'; })()" % json.dumps(text)
    return ev(js)


def wait_until(pred, timeout=30.0, tick=None, poll=0.1):
    t0 = time.time()
    last = None
    while time.time() - t0 < timeout:
        s = snap()
        if tick:
            tick(s)
        if pred(s):
            return s
        last = s
        time.sleep(poll)
    return last


def run_order(order, phase, timeout_plan=30.0, timeout_done=90.0, before_approve=None, on_status=None):
    """send an order, wait for plan, approve, auto-approve checkpoints, wait for done."""
    rec = {"phase": phase, "order": order, "t0": round(time.time() - T0, 2), "transitions": []}
    send(order)
    seen = {"k": None}

    def track(s):
        k = (s.get("status"), s.get("stageIdx"))
        if k != seen["k"]:
            seen["k"] = k
            rec["transitions"].append({"t": round(time.time() - T0, 2), "status": s.get("status"), "stageIdx": s.get("stageIdx")})
            log(phase, "->", k)
        if on_status:
            on_status(s)

    s = wait_until(lambda s: s.get("status") in ("await", "refused", "error", "help", "action", "action-ask", "clarify", "done"), timeout=timeout_plan, tick=track)
    rec["plan_state"] = s
    log(phase, "plan:", s.get("status"), "stages=", len((s.get("plan") or {}).get("stages") or []), "dry=", s.get("dry"))
    if s.get("status") != "await":
        rec["final"] = s
        return rec
    if before_approve:
        before_approve(s, rec)
    # approve
    click("approve")
    t0 = time.time()
    while time.time() - t0 < timeout_done:
        s = snap()
        track(s)
        if s.get("status") == "await-step":
            click("approve-step")
        if s.get("status") in ("done", "error", "stopped", "refused"):
            break
        time.sleep(0.1)
    rec["final"] = s
    log(phase, "final:", s.get("status"), "changes=", s.get("changeCount"), "undone=", s.get("undone"))
    return rec


def init_page():
    ws.call("Page.navigate", {"url": PAGE})
    t0 = time.time()
    ready = False
    while time.time() - t0 < 15:
        try:
            evs = []
            while True:
                e = ws.recv_event(timeout=0.05)
                if not e:
                    break
                evs.append(e)
            for e in evs:
                handle_event(e)
        except Exception:
            pass
        try:
            ok = ev("!!(window.Panel && document.getElementById('composer'))")
            if ok:
                ready = True
                break
        except Exception:
            pass
        time.sleep(0.2)
    log("page ready:", ready)


report = {"meta": {"page": PAGE, "viewport": [W, H], "chrome": CHROME, "started": time.strftime("%Y-%m-%d %H:%M:%S")}, "phases": []}

try:
    init_page()
    # wait a little for init (island seed)
    time.sleep(0.8)
    ev("localStorage.clear()")
    init_page()
    time.sleep(0.6)

    # ---- settings: local planner ----
    boot_info = ev("(() => ({title: document.title, provider: (window.Panel && Panel.state && Panel.state.settings && Panel.state.settings.provider) || (window.Panel && Panel.state && Panel.state.provider) || null, world: window.Panel && Panel.state && Panel.state.worldSeed || null, keys: Object.keys(window.Panel.state)}))()")
    log("boot info:", boot_info)
    report["boot"] = boot_info
    screenshot("00-boot.png")

    if click("settings"):
        time.sleep(0.4)
        set_ok = ev("(() => { const sel = document.getElementById('setProvider'); if (!sel) return 'no-select'; sel.value = 'local'; sel.dispatchEvent(new Event('change', {bubbles: true})); const b = document.getElementById('saveSettings'); if (b) b.click(); return 'saved'; })()")
        log("settings local:", set_ok)
        time.sleep(0.4)
    else:
        log("no settings button; trying local button:", click("local"))

    # ---- Phase 1: village (main chain) ----
    p1_shot = {"mid": 0}

    def p1_status(s):
        if s.get("status") == "building" and s.get("stageIdx", 0) >= 1 and p1_shot["mid"] == 0:
            p1_shot["mid"] = 1
            screenshot("03-building-stage.png")

    p1 = run_order("在湾边建一座带木栈道的小渔村", "P1-village", timeout_plan=30, timeout_done=120, on_status=p1_status)
    # re-snap await state (transitions don't store full snapshot). capture plan text from DOM:
    report["phases"].append(p1)
    screenshot("04-done-village.png")
    # flip receipt
    if click("flip"):
        time.sleep(0.5)
        screenshot("05-receipt-back.png")
        report["receipt_back_text"] = ev("(document.getElementById('panel') ? document.getElementById('panel').innerText.slice(0, 3000) : '')")
        click("flip")
        time.sleep(0.3)

    # ---- Phase 2: pause & resume ----
    p2 = run_order("在岛心搭个院子", "P2-pause-resume", timeout_plan=30, timeout_done=120,
                   before_approve=None)
    # Above already finished; do a separate run for pause: start a new order and pause mid-build
    # send order, wait await, approve, then after building begins pause
    p2b = {"phase": "P2b-pause-resume-live", "order": "给阿海盖一个家", "transitions": []}
    send("给阿海盖一个家")
    s = wait_until(lambda s: s.get("status") == "await", timeout=30)
    p2b["plan_state"] = s
    click("approve")
    t0 = time.time()
    paused = False
    while time.time() - t0 < 60:
        s = snap()
        k = (s.get("status"), s.get("stageIdx"))
        if not p2b["transitions"] or (p2b["transitions"][-1]["status"], p2b["transitions"][-1]["stageIdx"]) != k:
            p2b["transitions"].append({"t": round(time.time() - T0, 2), "status": s.get("status"), "stageIdx": s.get("stageIdx")})
            log("P2b ->", k)
        if s.get("status") == "await-step":
            click("approve-step")
        if s.get("status") == "building" and not paused:
            time.sleep(0.3)
            click("pause")
            time.sleep(0.4)
            sp = snap()
            p2b["paused_snapshot"] = {"status": sp.get("status"), "stageIdx": sp.get("stageIdx"), "childProgress": sp.get("childProgress"), "changeCount": sp.get("changeCount")}
            log("P2b paused:", p2b["paused_snapshot"])
            screenshot("06-paused.png")
            paused = True
            time.sleep(1.2)
            sp2 = snap()
            p2b["paused_still"] = sp2.get("status")
            click("resume")
        if s.get("status") in ("done", "error", "stopped"):
            break
        time.sleep(0.1)
    p2b["final"] = snap()
    log("P2b final:", p2b["final"].get("status"), "changes=", p2b["final"].get("changeCount"))
    report["phases"].append(p2b)

    # ---- Phase 3: edit plan (change plan by chat) ----
    p3 = {"phase": "P3-edit-plan", "transitions": [], "trace": []}
    send("在岛北边种一片松林")
    s = wait_until(lambda s: s.get("status") in ("await", "done", "help", "refused", "error"), timeout=30)
    p3["plan_state"] = s
    log("P3 plan:", s.get("status"), "stages=", [st.get("label") for st in ((s.get("plan") or {}).get("stages") or [])], "dry=", s.get("dry"))
    if s.get("status") == "await":
        screenshot("07a-plan-before-edit.png")
        send("房子都挪到西边，少盖一间")
        time.sleep(1.0)
        s2 = snap()
        p3["after_edit_1"] = {"status": s2.get("status"), "stages": [st.get("label") for st in ((s2.get("plan") or {}).get("stages") or [])], "dry": s2.get("dry"), "trace": s2.get("trace")}
        log("P3 after edit1:", p3["after_edit_1"])
        send("删掉第 2 步")
        time.sleep(1.0)
        s3 = snap()
        p3["after_edit_2"] = {"status": s3.get("status"), "stages": [st.get("label") for st in ((s3.get("plan") or {}).get("stages") or [])], "dry": s3.get("dry"), "trace": s3.get("trace")}
        log("P3 after edit2:", p3["after_edit_2"])
        screenshot("07b-plan-after-edit.png")
        # approve and run
        click("approve")
        t0 = time.time()
        while time.time() - t0 < 90:
            s = snap()
            if s.get("status") == "await-step":
                click("approve-step")
            if s.get("status") in ("done", "error", "stopped"):
                break
            time.sleep(0.1)
        p3["final"] = s
        log("P3 final:", s.get("status"), "changes=", s.get("changeCount"))
    report["phases"].append(p3)

    # ---- Phase 4: step undo ----
    p4 = {"phase": "P4-step-undo"}
    s0 = snap()
    p4["before"] = {"status": s0.get("status"), "changeCount": s0.get("changeCount"), "undoneList": s0.get("undoneList")}
    for act in ("undo-ask", "undo-step", "undo", "undo-confirm"):
        found = ev("!!document.querySelector('[data-act=\"%s\"]')" % act)
        log("P4 button", act, "present:", found)
    if click("undo-step") or click("undo-ask"):
        time.sleep(0.8)
        s1 = snap()
        p4["after"] = {"status": s1.get("status"), "changeCount": s1.get("changeCount"), "undoneList": s1.get("undoneList"), "trace": s1.get("trace")}
        screenshot("08-step-undo.png")
        log("P4 after undo:", p4["after"])
    else:
        p4["after"] = "no undo button"
    report["phases"].append(p4)

    # ---- Phase 5: ops ledger ----
    if click("log"):
        time.sleep(0.6)
        report["ops_panel_text"] = ev("(document.getElementById('logModal') ? document.getElementById('logModal').innerText.slice(0, 2500) : 'no logModal')")
        report["ops_metrics"] = ev("(window.Ops && Ops.metrics) ? Ops.metrics() : null")
        report["ops_recipes"] = ev("(window.Ops && Ops.recipes) ? Ops.recipes().length : null")
        screenshot("09-ops-ledger.png")
        log("ops metrics:", report.get("ops_metrics"))
        click("log")
        time.sleep(0.2)

    # ---- Phase 6: reload persistence (reload during a paused run) ----
    p6 = {"phase": "P6-reload"}
    send("在湾边建一座带木栈道的小渔村")
    s = wait_until(lambda s: s.get("status") == "await", timeout=30)
    p6["plan_status"] = s.get("status")
    if s.get("status") == "await":
        click("approve")
        t0 = time.time()
        while time.time() - t0 < 30:
            s = snap()
            if s.get("status") == "building":
                break
            time.sleep(0.1)
        time.sleep(0.4)
        p6["before_reload"] = {"status": s.get("status"), "stageIdx": s.get("stageIdx")}
        init_page()
        time.sleep(0.8)
        s_re = snap()
        p6["after_reload"] = {"status": s_re.get("status"), "stageIdx": s_re.get("stageIdx"), "childProgress": s_re.get("childProgress"), "changeCount": s_re.get("changeCount")}
        log("P6 after reload:", p6["after_reload"])
        screenshot("10-after-reload.png")
        # resume to finish
        click("resume")
        t0 = time.time()
        while time.time() - t0 < 60:
            s_re = snap()
            if s_re.get("status") == "await-step":
                click("approve-step")
            if s_re.get("status") in ("done", "error", "stopped"):
                break
            time.sleep(0.1)
        p6["final"] = {"status": s_re.get("status"), "changeCount": s_re.get("changeCount")}
        log("P6 final:", p6["final"])
    report["phases"].append(p6)

except Exception as ex:
    import traceback
    traceback.print_exc()
    report["error"] = repr(ex)
finally:
    drain()
    report["console_errors"] = console_errors
    report["failed_requests"] = failed_requests
    report["ended"] = time.strftime("%Y-%m-%d %H:%M:%S")
    with open(os.path.join(OUT, "run-log.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    log("console errors:", len(console_errors), "failed requests:", len(failed_requests))
    for e in console_errors[:10]:
        log("  ERR:", e["text"][:200])
    try:
        ws.__exit__(None, None, None)
    except Exception:
        pass
    try:
        proc.terminate()
    except Exception:
        pass
    try:
        time.sleep(0.4)
        shutil.rmtree(profile, ignore_errors=True)
    except Exception:
        pass
    log("done ->", OUT)