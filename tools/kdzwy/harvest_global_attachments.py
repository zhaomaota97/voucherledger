import time, os, json, urllib.request
from selenium import webdriver
from selenium.webdriver.edge.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.common.action_chains import ActionChains
import os

OUT = r"C:\Users\ning\Desktop\test"
DEST = os.path.join(OUT, "kdzwy-attachments")
PROFILE = os.path.join(OUT, ".edge-kdzwy2")
PHONE, PASSWD = os.environ.get("KD_PHONE", ""), os.environ.get("KD_PASSWORD", "")
os.makedirs(DEST, exist_ok=True)

opts = Options()
opts.add_argument("--headless=new")
opts.add_argument("--window-size=1680,1200")
opts.add_argument("--disable-gpu")
opts.add_argument("--lang=zh-CN")
opts.add_argument(rf"--user-data-dir={PROFILE}")
d = webdriver.Edge(options=opts)
d.set_page_load_timeout(120)


def click(t, w=1.6):
    for el in d.find_elements(By.XPATH, f"//*[normalize-space(text())='{t}']"):
        try:
            if el.is_displayed():
                el.click(); time.sleep(w); return True
        except Exception:
            pass
    return False


try:
    d.get("https://gj.kdzwy.com/index_new.html"); time.sleep(5)
    if "index_new" in d.current_url:
        a = d.find_element(By.ID, "log-account"); a.clear(); a.send_keys(PHONE)
        p = d.find_element(By.ID, "log-pwd"); p.clear(); p.send_keys(PASSWD)
        for el in d.find_elements(By.XPATH, "//*[normalize-space(text())='立即登录']"):
            try:
                ActionChains(d).move_to_element(el).pause(.2).click(el).perform(); break
            except Exception: pass
        time.sleep(9)
    click("记账报税", 3); click("记账", 3); click("记账服务", 7)
    click("进账簿", 3)
    for _ in range(20):
        ok = False
        for h in d.window_handles:
            try:
                d.switch_to.window(h)
                if "default.jsp" in d.current_url:
                    ok = True; break
            except Exception: pass
        if ok: break
        time.sleep(2)
    time.sleep(8)

    res = d.execute_async_script("""
      const done = arguments[arguments.length-1];
      fetch('/bs/file?m=findAll&index=1&size=200', {credentials:'include'})
        .then(r=>r.text()).then(t=>done(t)).catch(e=>done('ERR:'+e));
    """)
    payload = json.loads(res)
    items = payload["data"]["items"]
    print("附件总数:", payload["data"].get("totalsize"), "| 取到:", len(items))

    meta = []
    for it in items:
        url = it.get("FilePath")
        name = it.get("Name") or f"file-{it.get('BuFileId')}.bin"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            data = urllib.request.urlopen(req, timeout=60).read()
            safe = f"{it.get('BuFileId')}-{name}".replace("/", "_")
            with open(os.path.join(DEST, safe), "wb") as f:
                f.write(data)
            meta.append({"name": name, "emp": it.get("EmpName"), "date": it.get("Date"), "file": safe, "size": len(data), "url": url})
            print(f"  ok {name} {len(data)}B")
        except Exception as e:
            print("  FAIL", name, e)

    with open(os.path.join(DEST, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print("下载完成:", len(meta), "个 →", DEST)
finally:
    d.quit()
