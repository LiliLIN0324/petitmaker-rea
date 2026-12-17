# -*- coding: utf-8 -*-
"""Second scenario run on a fresh profile: plan editing by chat + step undo + whole-job undo."""
import sys, os, json, time, base64, tempfile, subprocess, shutil
sys.stdout.reconfigure(encoding="utf-8")
HERE = os.path.dirname(os.path.abspath(__file__))
SKILL_SCRIPTS = r"C:\Users\endTree\AppData\Local\DoubaoWork\User Data\Default\.doubaowork\agent_mode\workspace\.skills\html\scripts"
sys.path.insert(0, SKILL_SCRIPTS)
import shot  # noqa: E402

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PAGE = "file:///C:/%E8%B0%B7%E5%9C%B0%E5%B7%A5%E5%9D%8Area/index.html"
OUT = os.path.join(HERE, "rea-run")
os.makedirs(OUT, exist_ok=True)
W, H = 1440, 900
port = shot._pick_free_port()
profile = tempfile.mkdtemp(prefix="rea_run2_")
proc = subprocess.Popen(
    [CHROME, "--headless=new", "--force-device-scale-factor=1", "--no-first-run", "--disable-extensions",
     "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
     f"--window-size={W},{H}", f"--remote-debugging-port={port}", f"--user-data-dir={profile}", "about:blank"],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
console_errors, failed_requests = [], []
T0 = time.time()


def log(*a):
    print("[%6.1fs]" % (time.time() - T0), *a, flush=True)


def drain():
    for ev in ws._events:
        m = ev.get("method"); p = ev.get("params") or {}
        if m == "Runtime.consoleAPICalled" and p.get("type") in ("error", "assert"):
            console_errors.append({"type": "console.error", "text": " ".join(str(x.get("description") or x.get("value") or "") for x in (p.get("args") or []))[:400]})
        elif m == "Runtime.exceptionThrown":
            det = p.get("exceptionDetails") or {}; exc = det.get("exception") or {}
            console_errors.append({"type": "pageerror", "text": str(exc.get("description") or exc.get("value") or det.get("text") or "")[:400]})
        elif m == "Log.entryAdded":
            e = p.get("entry") or {}
            if e.get("level") == "error":
                console_errors.append({"type": "log.error", "text": str(e.get("text") or "")[:400]})
    ws._events.clear()


ws = shot._WSClient(shot._cdp_wait_target(port, 12.0)); ws.__enter__()
ws.call("Page.enable"); ws.call("Runtime.enable"); ws.call("Log.enable"); ws.call("Network.enable")
ws.call("Emulation.setDeviceMetricsOverride", {"width": W, "height": H, "deviceScaleFactor": 1, "mobile": False})


def ev(expr, timeout=30.0):
    r = ws.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True}, timeout=timeout)
    drain()
    res = r.get("result") or {}
    if res.get("exceptionDetails"):
        raise RuntimeError("JS: " + json.dumps(res["exceptionDetails"], ensure_ascii=False)[:500])
    return (res.get("result") or {}).get("value")


def screenshot(name):
    r = ws.call("Page.captureScreenshot", {"format": "png"}, timeout=20.0); drain()
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(base64.b64decode(r["result"]["data"]))
    log("screenshot", name)


SNAP = r"""
(() => { const P = window.Panel; if (!P) return {status:'no-panel'}; const a = P.state.active; if (!a) return {status:'none'};
 const tr = (a.trace||[]).map(x => (x && typeof x==='object') ? ((x.label||'')+' · '+(x.meta||'')) : String(x));
 return { status:a.status, stageIdx:a.stageIdx||0,
  plan: a.plan ? { title:a.plan.title||'', summary:(a.plan.summary||'').slice(0,300), stages:(a.plan.stages||[]).map(s=>({label:s.label||'', ops:(s.ops||s.steps||[]).length, checkpoint:!!s.checkpoint})) } : null,
  dry: a.dry ? { changes:a.dry.changes, refused:(a.dry.refused||[]).length } : null,
  changeCount:a.changeCount||0, results:(a.results||[]).length, trace:tr,
  receipt:(a.receipt ? (typeof a.receipt==='string' ? a.receipt.slice(0,800) : JSON.stringify(a.receipt).slice(0,800)) : null),
  undone:!!a.undone, undoneList:(a.undoneList||[]).length, flipped:!!a.flipped, confirmUndo:!!a.confirmUndo,
  error:a.error ? (a.error.kind||'err') : null }; })()
"""


def snap():
    return ev(SNAP)


def click(act):
    return ev("(() => { const b=document.querySelector('[data-act=\"%s\"]'); if(!b) return false; b.click(); return true; })()" % act)


def send(text):
    return ev("(() => { const ta=document.getElementById('composer'); if(!ta) return 'no-composer'; ta.value=%s; ta.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return 'sent'; })()" % json.dumps(text))


def wait_status(goal, timeout=30.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = snap()
        if s.get("status") in goal:
            return s
        time.sleep(0.1)
    return s


out = {"meta": {"page": PAGE, "viewport": [W, H], "started": time.strftime("%Y-%m-%d %H:%M:%S")}}
try:
    ws.call("Page.navigate", {"url": PAGE})
    t0 = time.time()
    while time.time() - t0 < 15:
        try:
            while ws.recv_event(timeout=0.05):
                pass
        except Exception:
            pass
        try:
            if ev("!!(window.Panel && document.getElementById('composer'))"):
                break
        except Exception:
            pass
        time.sleep(0.2)
    time.sleep(0.8)
    click("settings"); time.sleep(0.4)
    ev("(() => { const sel=document.getElementById('setProvider'); sel.value='local'; sel.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('saveSettings').click(); return 1; })()")
    time.sleep(0.4)

    # 1) plan of a village
    send("在湾边建一座带木栈道的小渔村")
    s = wait_status({"await", "done", "error", "refused"})
    out["plan_initial"] = s
    log("plan:", s.get("status"), [x["label"] for x in ((s.get("plan") or {}).get("stages") or [])], s.get("dry"))
    screenshot("11a-edit-plan-before.png")

    # 2) edit #1: move houses west & one fewer
    send("把房子挪到西边，少盖一间")
    time.sleep(1.2)
    s = snap()
    out["after_edit_1"] = {"text": "把房子挪到西边，少盖一间", "state": s}
    log("edit1 ->", s.get("status"), [x["label"] for x in ((s.get("plan") or {}).get("stages") or [])], s.get("dry"), s.get("trace"))
    screenshot("11b-edit-plan-after-1.png")

    # 3) edit #2: drop stage 2
    send("删掉第 2 步")
    time.sleep(1.2)
    s = snap()
    out["after_edit_2"] = {"text": "删掉第 2 步", "state": s}
    log("edit2 ->", s.get("status"), [x["label"] for x in ((s.get("plan") or {}).get("stages") or [])], s.get("dry"), s.get("trace"))
    screenshot("11c-edit-plan-after-2.png")

    # 4) approve and run to completion
    click("approve")
    t0 = time.time(); trans = []
    while time.time() - t0 < 120:
        s = snap(); k = (s.get("status"), s.get("stageIdx"))
        if not trans or trans[-1][1:] != list(k):
            trans.append([round(time.time() - T0, 2), k[0], k[1]]); log("->", k)
        if s.get("status") == "await-step":
            click("approve-step")
        if s.get("status") in ("done", "error", "stopped"):
            break
        time.sleep(0.1)
    out["transitions"] = trans
    out["final_after_approve"] = s
    log("final:", s.get("status"), "changes=", s.get("changeCount"))
    screenshot("11d-edit-plan-done.png")

    # 5) flip receipt, look at step list & undo-step
    click("flip"); time.sleep(0.6)
    s = snap()
    out["flipped"] = {"status": s.get("status"), "flipped": s.get("flipped"), "results": s.get("results")}
    screenshot("12-receipt-back.png")
    out["receipt_back_text"] = ev("document.getElementById('panel').innerText.slice(0, 2600)")

    out["undo_step_btn_present"] = ev("!!document.querySelector('[data-act=\"undo-step\"]')")
    before = s
    if click("undo-step"):
        time.sleep(1.0)
        s = snap()
        out["after_undo_step"] = {"before": {"changeCount": before.get("changeCount"), "results": before.get("results")},
                                  "after": {"status": s.get("status"), "changeCount": s.get("changeCount"), "results": s.get("results"), "undoneList": s.get("undoneList")}}
        log("after undo-step:", out["after_undo_step"])
        screenshot("13-after-undo-step.png")

    # 6) whole-job undo: undo-ask -> confirm
    out["undo_ask_btn_present"] = ev("!!document.querySelector('[data-act=\"undo-ask\"]')")
    if click("undo-ask"):
        time.sleep(0.5)
        screenshot("14-undo-confirm.png")
        out["confirm_box_text"] = ev("document.getElementById('panel').innerText.slice(0, 2600)")
        if click("undo-confirm"):
            time.sleep(1.0)
            s = snap()
            out["after_undo_job"] = {"status": s.get("status"), "undone": s.get("undone"), "undoneList": s.get("undoneList"), "changeCount": s.get("changeCount")}
            log("after undo-job:", out["after_undo_job"])
            screenshot("15-after-undo-job.png")
            out["panel_text_after_undo"] = ev("document.getElementById('panel').innerText.slice(0, 1500)")
except Exception as ex:
    import traceback; traceback.print_exc(); out["error"] = repr(ex)
finally:
    drain()
    out["console_errors"] = console_errors
    out["failed_requests"] = failed_requests
    with open(os.path.join(OUT, "run-log-2.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    log("console errors:", len(console_errors))
    try: ws.__exit__(None, None, None)
    except Exception: pass
    try: proc.terminate()
    except Exception: pass
    time.sleep(0.4)
    shutil.rmtree(profile, ignore_errors=True)
    log("done")