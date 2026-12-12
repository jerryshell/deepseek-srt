// ==UserScript==
// @name         DeepSeek SRT 上传助手 + YouTube 字幕下载
// @namespace    http://tampermonkey.net/
// @version      3.19
// @description  在 DeepSeek 上传 .srt 字幕（自动伪装为 .txt）、按提示词批量总结 MD/SRT（并发 2），并在 YouTube 页面添加「下载字幕」按钮。
// @author       Jerry
// @match        https://chat.deepseek.com/*
// @match        https://www.youtube.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=deepseek.com
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function () {
  "use strict";

  // === 配置 ===
  const DEFAULT_PROMPT =
    "通俗易懂总结，要求突出要点，禁止术语，禁止破折号；给出评价，必须客观，禁止反驳性人格，禁止为了反对而反对；给出实操落地指南，禁止假大空；";
  const STORAGE = {
    ENABLED: "srtAutoFill",
    MD: "mdAutoFill",
    PROMPT: "srtPrompt",
    NEWCHAT: "newChatAfterSend",
  };
  let autoFillEnabled = GM_getValue(STORAGE.ENABLED, true);
  let mdAutoFillEnabled = GM_getValue(STORAGE.MD, false);
  let promptText = GM_getValue(STORAGE.PROMPT, DEFAULT_PROMPT);
  let newChatAfterSend = GM_getValue(STORAGE.NEWCHAT, false);

  // === 页面控制面板（仅 DeepSeek 页面）===
  // 视觉层统一收在 UI_CSS：状态用 data-* 驱动，间距与颜色只在这里定义。
  // 面板在 DeepSeek 页，字幕轨道浮层与下载按钮在 YouTube 页，故按需注入。
  const UI_CSS = `
#ds-panel{
  position:fixed;right:calc(12px + env(safe-area-inset-right,0px));top:64px;z-index:2147483000;
  display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:16px;
  font-size:12px;line-height:1.5;color:#fff;user-select:none;-webkit-font-smoothing:antialiased;
  --gap:8px;--gutter:12px;
}
#ds-panel,#ds-panel *{box-sizing:border-box;}
/* 折叠态：实心主色按钮 */
/* 折叠态：实心主色按钮 */
.ds-dot{color:#f87171;}
#ds-panel[data-open="0"]{
  width:48px;height:48px;padding:0;font-weight:700;cursor:pointer;background:#4560f0;
  box-shadow:0 1px 2px rgba(0,0,0,.32),0 4px 12px rgba(0,0,0,.26);
}
#ds-panel[data-open="0"]:hover{filter:brightness(1.12);}
#ds-panel[data-open="0"]:active{transform:scale(.96);}
#ds-panel[data-open="0"]:focus-visible{outline:2px solid #93b0ff;outline-offset:2px;}
#ds-panel[data-open="0"] #ds-body{display:none;}
/* 展开态：分层阴影表达浮层高度，顶部高光代替描边 */
/* 节奏：块间 gap，面板边缘与横向 gutter；两者只在这里定义 */
#ds-panel[data-open="1"]{
  display:block;width:280px;padding:0 0 var(--gutter);background:rgba(17,17,22,.96);
  box-shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px rgba(0,0,0,.3),0 24px 48px rgba(0,0,0,.24),
    inset 0 1px 0 rgba(255,255,255,.07);
}
#ds-panel[data-open="1"] #ds-title{
  display:flex;align-items:center;justify-content:space-between;gap:var(--gutter);
  padding:var(--gutter) var(--gutter) var(--gap);margin-bottom:var(--gap);
  font-weight:600;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.1);
}
#ds-panel[data-open="1"] #ds-title:hover{background:rgba(255,255,255,.05);}
#ds-panel[data-open="1"] #ds-title span:last-child{color:#a1a1aa;font-size:15px;line-height:1;}
/* 设置行：整行可点，最小 36px 触达 */
#ds-panel .ds-row{
  display:flex;align-items:center;justify-content:space-between;gap:var(--gap);width:100%;
  min-height:36px;padding:7px var(--gutter);margin:0;border:0;background:none;font:inherit;
  color:#e4e4e7;text-align:left;cursor:pointer;
}
#ds-panel .ds-row:hover{background:rgba(255,255,255,.05);}
#ds-panel .ds-row:active{background:rgba(255,255,255,.09);}
#ds-panel .ds-row:focus-visible,#ds-panel .ds-row :focus-visible{
  outline:2px solid #93b0ff;outline-offset:-2px;border-radius:8px;
}
/* 滑动开关：位移走 transform，避免逐帧布局 */
#ds-panel .ds-switch{
  position:relative;flex-shrink:0;width:28px;height:16px;border-radius:999px;background:#5f5f68;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);transition:background-color .15s ease-out;
}
#ds-panel .ds-switch::after{
  content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;
  background:#d4d4d8;transition:transform .15s ease-out,background-color .15s ease-out;
}
#ds-panel .ds-switch[data-on="1"]{background:#4560f0;box-shadow:none;}
#ds-panel .ds-switch[data-on="1"]::after{transform:translateX(12px);background:#fff;}
#ds-panel .ds-edit{
  flex:1;min-width:0;padding:0;border:0;background:none;font:inherit;color:inherit;
  text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
#ds-panel .ds-hint{flex-shrink:0;font-size:11px;color:#8b8b96;}
#ds-panel .ds-input{
  flex:1;min-width:0;padding:5px 8px;background:#0b0b10;color:#fff;border:1px solid #4560f0;
  border-radius:6px;font:inherit;outline:none;user-select:text;
}
#ds-panel .ds-link{
  padding:3px 6px;border:0;border-radius:6px;background:none;font:inherit;font-size:11px;
  color:#a1a1aa;cursor:pointer;
}
#ds-panel .ds-link:hover{background:rgba(255,255,255,.1);color:#e4e4e7;}
#ds-panel .ds-link:focus-visible{outline:2px solid #93b0ff;outline-offset:1px;}
#ds-batch-btn{
  display:block;width:calc(100% - 2 * var(--gutter));margin:var(--gap) var(--gutter);
  padding:9px 0;border:0;border-radius:8px;background:#4560f0;color:#fff;font:inherit;
  font-weight:600;cursor:pointer;
}
#ds-batch-btn[data-mode="stop"]{background:#ef4444;}
#ds-batch-btn:hover{filter:brightness(1.12);}
#ds-batch-btn:active{transform:scale(.985);}
#ds-batch-btn:focus-visible{outline:2px solid #93b0ff;outline-offset:2px;}
/* 任务列表：分隔线与标题、状态行同一处理，行文字仍对齐 gutter */
#ds-taskhead{
  display:flex;align-items:center;justify-content:space-between;
  padding:0 var(--gutter) 4px;font-weight:600;
}
#ds-tasklist{
  max-height:150px;overflow-y:auto;padding:0 var(--gutter);
  border-top:1px solid rgba(255,255,255,.08);font-size:11px;line-height:1.6;
  font-variant-numeric:tabular-nums;scrollbar-width:thin;
}
#ds-tasklist .ds-task{
  padding:4px 0;border-bottom:1px solid rgba(255,255,255,.06);color:#a1a1aa;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
#ds-tasklist .ds-task:last-child{border-bottom:0;}
#ds-tasklist .is-done{color:#4ade80;}
#ds-tasklist .is-fail{color:#f87171;}
#ds-tasklist .is-run{color:#fbbf24;}
#ds-tasklist .is-work{color:#60a5fa;}
/* 状态 / 进度 / 提示 */
#ds-status{
  padding:var(--gap) var(--gutter) 0;border-top:1px solid rgba(255,255,255,.1);font-size:11px;
  line-height:1.5;color:#a1a1aa;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;
  user-select:text;
}
#ds-progress{
  margin:var(--gap) var(--gutter) 0;height:4px;border-radius:999px;
  background:rgba(255,255,255,.12);overflow:hidden;
}
#ds-progress > div{width:0;height:100%;background:#4560f0;border-radius:inherit;}
#ds-notice{
  padding:var(--gap) var(--gutter) 0;font-size:11px;line-height:1.4;min-height:1.2em;
  color:#a1a1aa;overflow-wrap:anywhere;user-select:text;
}
#ds-notice[data-error="1"]{color:#f87171;}
/* 运行日志 */
#ds-loghead{
  display:flex;align-items:center;justify-content:space-between;gap:var(--gap);
  padding:var(--gap) var(--gutter) 0;
}
#ds-logtitle{
  flex:1;padding:2px 0;border:0;background:none;font:inherit;font-size:11px;color:#a1a1aa;
  text-align:left;cursor:pointer;
}
#ds-logtitle:hover{color:#e4e4e7;}
#ds-logtitle:focus-visible,#ds-copy:focus-visible{outline:2px solid #93b0ff;outline-offset:1px;}
#ds-log{
  padding:var(--gap) var(--gutter) 0;max-height:130px;overflow-y:auto;
  font-size:11px;line-height:1.55;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:#a1a1aa;overflow-wrap:anywhere;user-select:text;scrollbar-width:thin;
}
/* 字幕轨道浮层（仅 YouTube 页） */
.ds-overlay,.ds-overlay *{box-sizing:border-box;}
.ds-overlay{
  position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;
  padding:16px;background:rgba(0,0,0,.5);
}
.ds-dialog{
  width:min(440px,100%);max-height:75vh;display:flex;flex-direction:column;padding:16px;
  border-radius:16px;background:#18181b;color:#fff;font-size:12px;box-shadow:0 8px 40px rgba(0,0,0,.45);
}
.ds-dialog .ds-dialog-title{padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.12);font-weight:600;}
.ds-dialog .ds-select{
  width:100%;margin-top:12px;padding:8px;border:1px solid #52525b;border-radius:8px;
  background:#0b0b10;color:#e4e4e7;font:inherit;
}
.ds-dialog .ds-select:focus-visible{outline:2px solid #93b0ff;outline-offset:1px;}
.ds-dialog .ds-dialog-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:12px;}
.ds-dialog .ds-btn{
  padding:8px 16px;border:0;border-radius:8px;background:#3f3f46;color:#e4e4e7;font:inherit;
  font-weight:600;cursor:pointer;
}
.ds-dialog .ds-btn:hover{filter:brightness(1.18);}
.ds-dialog .ds-btn:active{transform:scale(.97);}
.ds-dialog .ds-btn:focus-visible{outline:2px solid #93b0ff;outline-offset:2px;}
.ds-dialog .ds-btn[data-primary="1"]{background:#4560f0;color:#fff;}
/* YouTube 下载按钮 */
#yt-srt-wrap{position:absolute;top:0;right:0;display:flex;gap:8px;z-index:10;}
.yt-srt-btn{
  flex-shrink:0;padding:7px 14px;border:0;border-radius:999px;background:#065fd4;color:#fff;
  font:inherit;font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer;
}
.yt-srt-btn:hover{filter:brightness(1.12);}
.yt-srt-btn:active{transform:scale(.96);}
.yt-srt-btn:focus-visible{outline:2px solid #3ea6ff;outline-offset:2px;}
.yt-srt-btn[disabled]{opacity:.6;cursor:default;}
@media (prefers-reduced-motion:reduce){
  #ds-panel,#ds-panel *,.ds-overlay,.ds-dialog .ds-btn,.yt-srt-btn{transition:none !important;}
}
`;

  function ensureUiStyles() {
    if (document.getElementById("ds-ui-style")) return;
    const style = document.createElement("style");
    style.id = "ds-ui-style";
    style.textContent = UI_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // 日志区展开/收起：logMsg 自动展开与点击标题共用，顺带同步 aria
  function toggleLogBox(show) {
    const box = document.getElementById("ds-log");
    const title = document.getElementById("ds-logtitle");
    if (!box || !title) return;
    box.style.display = show ? "block" : "none";
    title.textContent = show ? "运行日志 ▾" : "运行日志 ▸";
    title.setAttribute("aria-expanded", String(show));
  }

  // 面板标题：展开态显示名称与收起符，折叠态显示缩写（运行中带红点）
  function paintPanelTitle() {
    const panel = document.getElementById("ds-panel");
    const title = document.getElementById("ds-title");
    if (!panel || !title) return;
    title.innerHTML =
      panel.dataset.open === "1"
        ? "<span>SRT 助手</span><span>−</span>"
        : batch.running
          ? 'SRT <span class="ds-dot">●</span>'
          : "SRT";
  }

  function buildPanel() {
    if (location.hostname !== "chat.deepseek.com" || document.getElementById("ds-panel")) return;
    ensureUiStyles();
    const panel = document.createElement("div");
    panel.id = "ds-panel";
    panel.dataset.open = "0";
    panel.tabIndex = 0;
    // 标题栏：折叠为 48px 小按钮，点击展开/收起；键盘 Enter/Space 展开、Esc 收起
    const title = document.createElement("div");
    title.id = "ds-title";
    const body = document.createElement("div");
    body.id = "ds-body";
    panel.appendChild(title);
    panel.appendChild(body);
    const apply = (open) => {
      panel.dataset.open = open ? "1" : "0";
      panel.tabIndex = open ? -1 : 0; // 展开后焦点交给内部控件
      // 折叠态整体是一个按钮（读屏报到名称与展开状态），展开后回归普通容器
      if (open) {
        panel.removeAttribute("role");
        panel.removeAttribute("aria-expanded");
      } else {
        panel.setAttribute("role", "button");
        panel.setAttribute("aria-expanded", "false");
      }
      paintPanelTitle();
    };
    panel.expand = () => apply(true); // 供错误通知自动展开
    panel.addEventListener("click", () => {
      if (panel.dataset.open === "0") apply(true);
    });
    title.addEventListener("click", (e) => {
      if (panel.dataset.open === "1") {
        e.stopPropagation();
        apply(false);
      }
    });
    panel.addEventListener("keydown", (e) => {
      const open = panel.dataset.open === "1";
      if (e.key === "Escape" && open && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        apply(false);
      } else if (!open && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        apply(true);
      }
    });

    // 开关行：真 button + role=switch，键盘 Space/Enter 白送，aria-checked 供读屏
    function toggleRow(label, key, get, set) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "ds-row";
      row.setAttribute("role", "switch");
      const span = document.createElement("span");
      span.textContent = label;
      const state = document.createElement("span");
      state.className = "ds-switch";
      const paint = () => {
        state.dataset.on = get() ? "1" : "0";
        row.setAttribute("aria-checked", String(get()));
      };
      row.appendChild(span);
      row.appendChild(state);
      row.addEventListener("click", () => {
        set(!get());
        GM_setValue(key, get());
        paint();
      });
      paint();
      return row;
    }

    // 行内编辑行：整行可点，点击换成输入框（回车/失焦保存，Esc 取消）
    function inlineEditRow(prefix, getText, onSave) {
      const row = document.createElement("div");
      row.className = "ds-row";
      const label = document.createElement("button");
      label.type = "button";
      label.className = "ds-edit";
      const paint = () => {
        label.textContent = prefix + getText();
        label.title = prefix + getText(); // 截断时可悬停看全文
      };
      paint();
      const hint = document.createElement("span");
      hint.className = "ds-hint";
      hint.textContent = "编辑";
      row.appendChild(label);
      row.appendChild(hint);
      row.addEventListener("click", () => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "ds-input";
        input.value = getText();
        label.replaceWith(input);
        input.focus();
        // 全选方便整体替换；再把滚动位置拉回开头，否则只能看到提示词结尾
        input.select();
        input.scrollLeft = 0;
        // isConnected 去重：Esc 移除输入框后浏览器补发的 blur 不再提交
        const finish = (commit) => {
          if (!input.isConnected) return;
          const v = input.value.trim();
          if (commit && v) onSave(v);
          input.replaceWith(label);
          paint();
        };
        input.addEventListener("blur", () => finish(true));
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          }
          if (e.key === "Escape") finish(false);
        });
      });
      return row;
    }

    // 提示词行
    const promptRow = inlineEditRow(
      "提示词: ",
      () => promptText,
      (v) => {
        promptText = v;
        GM_setValue(STORAGE.PROMPT, promptText);
      },
    );

    const batchBtn = document.createElement("button");
    batchBtn.type = "button";
    batchBtn.id = "ds-batch-btn";
    batchBtn.textContent = "批量上传 MD/SRT";
    batchBtn.addEventListener("click", () => {
      if (batch.running) {
        stopBatch();
        return;
      }
      if (batch.tasks.length && batch.pendingFiles?.length) {
        logMsg("开始处理 " + batch.tasks.length + " 个文件");
        runBatch(batch.pendingFiles);
      } else {
        logMsg("打开批量文件选择器");
        pickBatchFiles();
      }
    });

    // 任务列表区（选文件后展示，可逐项看状态）
    const taskBox = document.createElement("div");
    taskBox.id = "ds-taskbox";
    taskBox.style.display = "none";
    const taskHead = document.createElement("div");
    taskHead.id = "ds-taskhead";
    const taskTitle = document.createElement("span");
    taskTitle.textContent = "任务";
    const clearLink = document.createElement("button");
    clearLink.type = "button";
    clearLink.className = "ds-link";
    clearLink.textContent = "清空";
    clearLink.addEventListener("click", clearTasks);
    taskHead.appendChild(taskTitle);
    taskHead.appendChild(clearLink);
    const taskList = document.createElement("div");
    taskList.id = "ds-tasklist";
    taskBox.appendChild(taskHead);
    taskBox.appendChild(taskList);

    body.appendChild(taskBox);
    body.appendChild(
      toggleRow(
        "自动填空 (SRT)",
        STORAGE.ENABLED,
        () => autoFillEnabled,
        (v) => (autoFillEnabled = v),
      ),
    );
    body.appendChild(
      toggleRow(
        "自动填空 (MD)",
        STORAGE.MD,
        () => mdAutoFillEnabled,
        (v) => (mdAutoFillEnabled = v),
      ),
    );
    body.appendChild(
      toggleRow(
        "发送后新对话",
        STORAGE.NEWCHAT,
        () => newChatAfterSend,
        (v) => (newChatAfterSend = v),
      ),
    );
    body.appendChild(promptRow);
    body.appendChild(batchBtn);
    setBatchBtnState();

    const statusRow = document.createElement("div");
    statusRow.id = "ds-status";
    statusRow.textContent = getStatusText();
    body.appendChild(statusRow);

    // 进度条（运行中显示）
    const progress = document.createElement("div");
    progress.id = "ds-progress";
    progress.style.display = "none";
    const bar = document.createElement("div");
    progress.appendChild(bar);
    body.appendChild(progress);

    const notice = document.createElement("div");
    notice.id = "ds-notice";
    body.appendChild(notice);

    // 日志区：默认收起，点击标题展开；运行中自动展开
    const logHead = document.createElement("div");
    logHead.id = "ds-loghead";
    const logTitle = document.createElement("button");
    logTitle.type = "button";
    logTitle.id = "ds-logtitle";
    logTitle.textContent = "运行日志 ▸";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.id = "ds-copy";
    copyBtn.className = "ds-link";
    copyBtn.textContent = "复制日志";
    copyBtn.addEventListener("click", () => {
      const text = batch.logs.join("\n") || "（无日志）";
      navigator.clipboard.writeText(text).then(() => {
        const prev = copyBtn.textContent;
        copyBtn.textContent = "已复制";
        setTimeout(() => (copyBtn.textContent = prev), 1200);
      });
    });
    logHead.appendChild(logTitle);
    logHead.appendChild(copyBtn);
    const logBox = document.createElement("div");
    logBox.id = "ds-log";
    logBox.style.display = "none";
    body.appendChild(logHead);
    body.appendChild(logBox);
    toggleLogBox(false);
    logTitle.addEventListener("click", () => toggleLogBox(logBox.style.display === "none"));

    document.body.appendChild(panel);
    apply(false); // 默认折叠
  }

  function panelNotice(text, isError) {
    if (!document.getElementById("ds-panel")) buildPanel();
    // 重新取一次：buildPanel 可能刚建好面板
    if (isError) document.getElementById("ds-panel")?.expand?.(); // 错误时自动展开面板
    const notice = document.getElementById("ds-notice");
    if (!notice) return;
    notice.textContent = text;
    notice.dataset.error = isError ? "1" : "0";
    notice.dataset.ts = String(Date.now());
    setTimeout(() => {
      if (Date.now() - Number(notice.dataset.ts || 0) >= 3000) notice.textContent = "";
    }, 3200);
  }
  function getStatusText() {
    if (batch.running) {
      return (
        "处理中 " +
        (batch.done + batch.failed) +
        "/" +
        batch.total +
        "（进行中 " +
        countNewChatSessions() +
        "）"
      );
    }
    if (batch.total > 0)
      return (
        "上次：成功 " +
        batch.done +
        "，失败 " +
        batch.failed +
        (batch.lastError ? "｜" + batch.lastError : "")
      );
    return ""; // 无任务时不显示状态
  }

  // === 核心：把 .srt 伪装成 .txt（拦截 File.name/type + FormData 替换）===
  // .srt 检测与改名，多处调用点共用
  const isSrt = (name) => /\.srt$/i.test(name);
  const toTxt = (name) => name.replace(/\.srt$/i, ".txt");
  const origNameDesc = Object.getOwnPropertyDescriptor(File.prototype, "name");
  const origTypeDesc = Object.getOwnPropertyDescriptor(File.prototype, "type");
  // 原始文件名：绕开下面伪装用的 name getter（.srt 会被读成 .txt）
  const realName = (f) => (origNameDesc ? origNameDesc.get.call(f) : f.name);

  // .srt 触发自动填空并改名；.md 在开关开启时只填空
  if (origNameDesc) {
    Object.defineProperty(File.prototype, "name", {
      get() {
        const name = origNameDesc.get.call(this);
        if (isSrt(name)) {
          if (autoFillEnabled) scheduleAutoFill();
          return toTxt(name);
        }
        if (/\.md$/i.test(name) && mdAutoFillEnabled) scheduleAutoFill();
        return name;
      },
      configurable: true,
    });
  }

  // .srt 的 MIME 伪装为 text/plain，绕过前端格式校验
  if (origTypeDesc) {
    Object.defineProperty(File.prototype, "type", {
      get() {
        const name = origNameDesc.get.call(this);
        return isSrt(name) ? "text/plain" : origTypeDesc.get.call(this);
      },
      configurable: true,
    });
  }

  // 关键：FormData 序列化不走 JS getter（Blink 读内部槽位），
  // 所以必须在入 FormData 时把 .srt 换成新的 .txt File 对象，服务器才收到 .txt 名。
  function wrapSrt(value) {
    if (value instanceof File) {
      try {
        const name = origNameDesc.get.call(value);
        if (isSrt(name)) {
          logMsg("SRT 伪装: " + name + " → " + toTxt(name));
          return new File([value], toTxt(name), {
            type: "text/plain",
            lastModified: value.lastModified,
          });
        }
      } catch (e) {
        logMsg("SRT 伪装异常: " + e.message);
      }
    }
    return value;
  }
  const fdProto = FormData.prototype;
  const origAppend = fdProto.append;
  fdProto.append = function (name, value, filename) {
    return origAppend.call(this, name, wrapSrt(value), filename);
  };
  const origSet = fdProto.set;
  fdProto.set = function (name, value, filename) {
    return origSet.call(this, name, wrapSrt(value), filename);
  };

  // === 自动填空与发送后新对话 ===
  // React 受控组件必须用原生 setter 赋值并派发 input 事件，才能触发其 onChange
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;

  function findInput() {
    const sel = [
      'textarea[placeholder*="消息"]',
      'textarea[placeholder*="Message"]',
      "#chat-input",
      '[role="textbox"]',
      "textarea",
    ];
    for (const s of sel) {
      const el = document.querySelector(s);
      if (el) return el;
    }
    return null;
  }

  // 查找「开启新对话」按钮：DeepSeek 中它是一个 div+span，不是 button
  function findNewChatButton() {
    const all = document.querySelectorAll("div[tabindex], button");
    for (const el of all) {
      const t = (el.textContent || "").trim();
      const aria = el.getAttribute("aria-label") || "";
      if (
        t === "开启新对话" ||
        t === "New chat" ||
        aria.includes("开启新对话") ||
        aria.includes("New chat")
      ) {
        return el;
      }
    }
    return null;
  }

  // 模拟官方快捷键开新对话（macOS 是 ⌘J，其他是 Ctrl+J）
  function shortcutNewChat() {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "j",
        bubbles: true,
        ...(isMac ? { metaKey: true } : { ctrlKey: true }),
      }),
    );
  }

  // SPA 路由变化事件：DeepSeek 用 pushState 切页（popstate 不触发），patch 一下派发自定义事件
  for (const m of ["pushState", "replaceState"]) {
    const orig = history[m].bind(history);
    history[m] = (...args) => {
      const r = orig(...args);
      window.dispatchEvent(new Event("ds:navigate"));
      return r;
    };
  }

  let pendingFill = false;
  let watchingSend = false;
  // 批量预览激活时禁止自动填空（showBatchPreview 读取 f.name 会误触 File getter）
  let batchPreviewActive = false;

  // 发送后开新对话：监听 URL。DeepSeek 发消息后进会话页 /a/chat/s/...，开新对话回 /。
  // 注意：若在已有会话里发消息（URL 不变）则检测不到。
  function watchSendThenNewChat() {
    if (!newChatAfterSend || watchingSend) return;
    watchingSend = true;
    logMsg("发送后新对话: 开始监听路由");
    const onNav = () => {
      if (!/\/a\/chat\/s\//.test(location.href)) return; // 只认进入会话页
      window.removeEventListener("ds:navigate", onNav);
      window.removeEventListener("popstate", onNav);
      watchingSend = false;
      // 防抖：等路由稳定、DOM 重建完成再触发
      setTimeout(() => {
        const btn = findNewChatButton();
        if (btn) {
          logMsg("发送后新对话: 点击开启新对话按钮");
          btn.click();
        } else {
          logMsg("发送后新对话: 未找到按钮，用快捷键 Ctrl+J");
          shortcutNewChat();
        }
      }, 300);
    };
    window.addEventListener("ds:navigate", onNav);
    window.addEventListener("popstate", onNav); // 浏览器前进/后退兜底
  }

  // 自动填空：等输入框渲染出来；已有内容则不覆盖。批量期间（预览/运行）禁用，processFile 自己填空
  function scheduleAutoFill() {
    if (batchPreviewActive || batch.running) return;
    if (pendingFill) return;
    logMsg("自动填空排队");
    pendingFill = true;

    let attempts = 0;
    const maxAttempts = 15;
    function retry() {
      // 批量预览/运行激活后取消排队中的填空（processFile 自己会填空）
      if (batchPreviewActive || batch.running) {
        pendingFill = false;
        return;
      }
      attempts++;
      const input = findInput();
      if (input) {
        if (input.value.trim()) {
          pendingFill = false;
          return;
        }
        nativeSetter.call(input, promptText);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        logMsg("已自动填提示词");
        pendingFill = false;
        watchSendThenNewChat();
      } else if (attempts < maxAttempts) {
        setTimeout(retry, 300);
      } else {
        pendingFill = false;
        logMsg("自动填空失败: " + maxAttempts + " 次未找到输入框");
      }
    }
    setTimeout(retry, 500);
  }

  // === 批量处理（并发 2，侧边栏实时计数）===
  // 发送前查闸：侧边栏「新对话」会话数 < 2 才放行下一个文件。
  // 完成信号：生成完成后 DeepSeek 自动把会话标题改为内容摘要，计数减少。
  const MAX_CONCURRENT = 2;
  const batch = {
    running: false,
    queue: [],
    stop: false,
    fileReady: false,
    uploadId: "",
    currentFileName: "",
    sent: false,
    lastError: "",
    tasks: [],
    pendingFiles: null,
    logs: [],
    total: 0,
    done: 0,
    failed: 0,
  };

  function waitFor(pred, timeoutMs) {
    return new Promise((resolve) => {
      const start = Date.now();
      (function poll() {
        if (pred()) return resolve(true);
        if (Date.now() - start > timeoutMs) return resolve(false);
        setTimeout(poll, 500);
      })();
    });
  }

  // 发送确认：粘性标志 batch.sent + 一次性推送（XHR 钩子发 completion 时通知），避免轮询
  let sentWaiters = [];
  function notifySent() {
    const ws = sentWaiters;
    sentWaiters = [];
    ws.forEach((r) => r());
  }
  function waitSent(timeoutMs) {
    if (batch.sent) return Promise.resolve(true);
    return new Promise((resolve) => {
      const w = () => {
        clearTimeout(tid);
        resolve(true);
      };
      const tid = setTimeout(() => {
        sentWaiters = sentWaiters.filter((x) => x !== w);
        resolve(false);
      }, timeoutMs);
      sentWaiters.push(w);
    });
  }

  // 面板日志：进面板（ds-log）实时显示可复制；同时刷新状态栏与进度条（batch 变化必经点）
  function logMsg(line) {
    const d = new Date();
    const ts =
      String(d.getMinutes()).padStart(2, "0") + ":" + String(d.getSeconds()).padStart(2, "0");
    batch.logs.push("[" + ts + "] " + line);
    if (batch.logs.length > 1000) batch.logs.shift();
    const box = document.getElementById("ds-log");
    if (box) {
      // 运行中自动展开日志区
      toggleLogBox(true);
      const row = document.createElement("div");
      row.textContent = "[" + ts + "] " + line;
      box.appendChild(row);
      box.scrollTop = box.scrollHeight;
    }
    // 状态栏 + 进度条同步（面板可能尚未构建，getElementById 为空则跳过）
    const panel = document.getElementById("ds-panel");
    if (panel) {
      const status = panel.querySelector("#ds-status");
      if (status) status.textContent = getStatusText();
      // 标题：折叠态显示运行红点，展开态显示名称
      paintPanelTitle();
      const progress = panel.querySelector("#ds-progress");
      const bar = progress?.firstChild;
      if (progress && bar) {
        if (batch.running && batch.total > 0) {
          progress.style.display = "block";
          bar.style.width = ((batch.done + batch.failed) / batch.total) * 100 + "%";
        } else {
          progress.style.display = "none";
        }
      }
    }
  }

  // DeepSeek XHR 信号：fetch_files 确认上传成功，upload_file 记录日志
  function handleDeepSeekSignals(url, xhr) {
    if (!batch.running) return;
    try {
      const short = url.replace("https://chat.deepseek.com", "");
      if (url.includes("fetch_files")) {
        const d = JSON.parse(xhr.responseText);
        const files = d?.data?.biz_data?.files || d?.data?.files || [];
        const summary = files.map((f) => (f.file_name || f.name) + ":" + (f.status || "?"));
        logMsg(
          "fetch_files(" +
            xhr.status +
            "): " +
            (summary.join(", ") || "(空)") +
            " | 期望: " +
            batch.currentFileName,
        );
        // 完整响应体（截断）：繁忙/拒绝时 biz_error 等信息在这里面
        logMsg(
          "fetch_files 响应: " +
            String(xhr.responseText || "")
              .replace(/\s+/g, " ")
              .slice(0, 300),
        );
        const f = files.find(
          (f) => normName(f.file_name || f.name) === normName(batch.currentFileName),
        );
        if (f?.status === "SUCCESS") {
          logMsg("XHR fetch_files: SUCCESS");
          batch.fileReady = true;
          notifyFileReady(true, batch.currentFileName);
        } else if (f?.status === "FAIL") {
          logMsg("XHR fetch_files: 服务器拒绝 (FAIL)");
          notifyFileReady(false, batch.currentFileName);
        }
      }
      if (short.startsWith("/api/v0/file/upload_file")) {
        if (xhr.status !== 200) {
          logMsg(
            "upload_file 非 200 (" +
              xhr.status +
              "): " +
              String(xhr.responseText || "")
                .replace(/\s+/g, " ")
                .slice(0, 300),
          );
        }
        try {
          const d = JSON.parse(xhr.responseText);
          const biz = d?.data?.biz_data || {};
          // 服务器限流：标记后由 runBatch 把当前文件放回队首，等待后重试（不直接停批）
          if (d?.data?.biz_code === 7 || /rate limit/i.test(String(d?.data?.biz_msg || ""))) {
            batch.rateLimited = true;
            logMsg("触发服务器限流，该文件将延迟重试");
          }
          logMsg(
            "upload_file: " +
              xhr.status +
              " " +
              (biz.status || "?") +
              " (" +
              (biz.name || "?") +
              ")",
          );
          // 完整响应体（截断）：服务器繁忙时的错误信息在这里面
          logMsg(
            "upload_file 响应: " +
              String(xhr.responseText || "")
                .replace(/\s+/g, " ")
                .slice(0, 300),
          );
          const id = biz.id;
          if (id) {
            batch.uploadId = id;
            logMsg("upload_file ID: " + id.slice(0, 24) + "…");
          } else {
            logMsg("upload_file 响应无 ID，可能失败");
          }
          // 服务器直接回 SUCCESS（无需 PENDING→fetch_files 流程）时立即放行，
          // 否则前端可能不发 fetch_files，会一直等到超时
          if (biz.status === "SUCCESS" && !batch.fileReady) {
            logMsg("upload_file 即 SUCCESS，直接就绪");
            batch.fileReady = true;
            notifyFileReady(true, batch.currentFileName);
          }
        } catch {
          logMsg(
            "upload_file 响应解析失败: " +
              xhr.status +
              " " +
              String(xhr.responseText || "").slice(0, 120),
          );
        }
      }
      if (url.includes("/api/v0/chat/completion")) {
        // 发送响应：200 = 已受理（SSE 首行含消息状态），非 200 = 发送失败
        if (xhr.status === 200) {
          const first =
            String(xhr.responseText || "")
              .split("\n")
              .find((l) => l.trim().startsWith("data:")) || "";
          logMsg("completion 响应: 200" + (first ? " | " + first.trim().slice(0, 100) : ""));
        } else {
          // 发送失败：撤销 sent 标记，让 processFile 判「发送未确认」并记失败
          batch.sent = false;
          logMsg(
            "completion 响应: " +
              xhr.status +
              "（发送失败） " +
              String(xhr.responseText || "")
                .replace(/\s+/g, " ")
                .slice(0, 500),
          );
        }
      }
    } catch (e) {
      logMsg("信号解析错误: " + url + " " + e.message);
    }
  }

  const normName = (s) =>
    String(s || "")
      .replace(/\s+/g, " ")
      .trim();

  // 上传就绪：等 fetch_files SUCCESS（XHR 拦截或主动轮询）。
  // DOM chip 只说明 DeepSeek 已接收文件，不代表就绪（服务器繁忙时延后），发送才不会被吞。
  let fileReadyWaiters = []; // {name, resolve}，按文件名匹配，并发 2 互不误触
  function notifyFileReady(ok, name) {
    const target = name ? fileReadyWaiters.filter((w) => w.name === name) : fileReadyWaiters;
    fileReadyWaiters = name ? fileReadyWaiters.filter((w) => w.name !== name) : [];
    target.forEach((w) => w.resolve(ok));
  }
  // 主动 fetch_files 轮询：前端可能不发 fetch，必须等到明确状态才发送。返回停止函数。
  function pollFileStatus(name, resolve) {
    let stopped = false;
    let netErrLogged = false; // 网络错误只打一次，避免刷屏
    const poll = async () => {
      // 循环头检查停止标志：stop 可能在 await fetch 期间被调用，只清 timer 拦不住新一轮
      if (stopped) return;
      const id = batch.uploadId;
      if (!id) return setTimeout(poll, 2000);
      try {
        const r = await fetch("/api/v0/file/fetch_files?file_ids=" + encodeURIComponent(id), {
          credentials: "include",
          // 服务器繁忙时请求可能挂起，8s 无响应则放弃本轮重试（否则轮询死掉）
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          if (!netErrLogged) {
            netErrLogged = true;
            logMsg("主动 fetch_files: HTTP " + r.status);
          }
        } else {
          netErrLogged = false;
        }
        const d = await r.json();
        const files = d?.data?.biz_data?.files || [];
        const f = files.find((x) => normName(x.file_name || x.name) === normName(name));
        if (f?.status === "SUCCESS") {
          logMsg("主动 fetch_files: SUCCESS");
          batch.fileReady = true;
          resolve(true);
          return;
        }
        if (f?.status === "FAIL") {
          logMsg("主动 fetch_files: 服务器拒绝 (FAIL)");
          resolve(false);
          return;
        }
        // 每轮打状态（PENDING/PARSING 等），可见服务器处理进度与恢复时机
        logMsg(
          "主动 fetch_files 轮询: " +
            (f?.status || "未找到文件") +
            " (" +
            (f?.file_name || name).slice(0, 30) +
            ")",
        );
      } catch (e) {
        if (!netErrLogged) {
          netErrLogged = true;
          logMsg("主动 fetch_files: 请求异常 " + e.message);
        }
      }
      // fetch 返回后再查一次停止标志（stop 可能在 await 期间被调）
      if (stopped) return;
      setTimeout(poll, 2000);
    };
    poll();
    return () => (stopped = true);
  }
  async function waitFileReady(name, timeoutMs) {
    if (batch.fileReady || batch.stop) return true;
    return new Promise((resolve) => {
      let stop = null;
      let done = false;
      let timeoutId = null;
      let errMo = null;
      // 统一出口：resolve 后清理超时与轮询，避免残留回调
      const waiter = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timeoutId);
        if (errMo) errMo.disconnect();
        if (stop) stop();
        fileReadyWaiters = fileReadyWaiters.filter((w) => w !== waiter);
        resolve(ok);
      };
      fileReadyWaiters.push({ name, resolve: waiter });
      // DeepSeek 对上传失败的文件显示「请删除异常文件再发送」，用 MutationObserver 检测，命中即判失败
      errMo = new MutationObserver(() => {
        if (done) return;
        if (document.body.innerText.includes("请删除异常文件")) {
          logMsg("检测到「请删除异常文件」提示，文件上传失败");
          waiter(false);
        }
      });
      errMo.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      // upload_file 10s 无 ID（服务器繁忙/响应异常）→ 快速失败，不空等 30s
      setTimeout(() => {
        if (done) return;
        if (!batch.uploadId) {
          logMsg("上传 10s 未拿到 upload ID，判定上传失败");
          waiter(false);
        }
      }, 10000);
      timeoutId = setTimeout(() => {
        logMsg("上传就绪等待超时，upload ID: " + (batch.uploadId || "空"));
        waiter(false);
      }, timeoutMs);
      // 先给 DeepSeek 前端 2s 发 fetch_files 的机会，未发则由主动轮询接管
      setTimeout(() => {
        if (batch.fileReady) return;
        stop = pollFileStatus(name, waiter);
      }, 2000);
    });
  }

  // 注入文件到 DeepSeek 隐藏 input 并触发 change（与拖入效果一致）
  function injectFile(file) {
    const input = document.querySelector('input[type="file"]');
    if (!input) return false;
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  // DeepSeek 发送按钮：圆形图标按钮（无 aria-label/title，tooltip 是自定义组件）。
  // 按位置+形状匹配：输入框附近范围内最后一个圆形小按钮（发送按钮在输入区最右）。
  function findSendButton() {
    const input = findInput();
    if (!input) return null;
    let root = input;
    for (let i = 0; i < 6 && root.parentElement; i++) root = root.parentElement;
    const btns = root.querySelectorAll('button, [role="button"]');
    let found = null;
    for (const b of btns) {
      if (b.closest("#ds-panel")) continue;
      const r = b.getBoundingClientRect();
      if (r.width < 60 && r.height < 60) {
        const cs = getComputedStyle(b);
        if (cs.borderRadius === "50%" || /%/.test(cs.borderRadius)) found = b;
      }
    }
    return found;
  }

  // 发送并确认：循环重试（服务器繁忙时 couldSubmit 延迟就绪，单次点击/Enter 会被吞）。
  // 每轮：点按钮（2s）→ 未确认则补 Enter（2.5s）→ 循环直到 sent 或 30s 超时。
  // 确认 = completion 请求已发出（send 拦截置 batch.sent）或 URL 跳会话页；
  // 不会双发：生效时 sent 立即置 true，未生效时无副作用。
  async function sendAndConfirm() {
    batch.sent = false;
    const deadline = Date.now() + 30000;
    let round = 0;
    while (Date.now() < deadline && !batch.stop) {
      round++;
      // 异常附件提示 = 当前文件无法发送，立即失败，不白等 30s 重试
      if (document.body.innerText.includes("请删除异常文件")) {
        logMsg("检测到「请删除异常文件」，发送中止");
        return false;
      }
      const btn = findSendButton();
      if (btn) {
        logMsg("点击发送按钮");
        btn.click();
        const ok = await Promise.race([
          waitSent(2000),
          waitFor(() => /\/a\/chat\/s\//.test(location.href) || batch.stop, 2000),
        ]);
        if (ok || batch.stop) return !batch.stop;
      } else {
        logMsg("未找到发送按钮");
      }
      const input = findInput();
      if (input) {
        logMsg("改用 Enter 发送");
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            bubbles: true,
            cancelable: true,
          }),
        );
        const ok = await Promise.race([
          waitSent(2500),
          waitFor(() => /\/a\/chat\/s\//.test(location.href), 2500),
        ]);
        if (ok) return true;
      }
      logMsg(
        "发送未确认，重试（第 " +
          round +
          " 轮，剩余 " +
          Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) +
          "s）",
      );
    }
    return false;
  }

  // 确保输入框干净：会话页先回首页；首页有残留草稿则开新对话清除。
  // force=true 时无条件开新对话（失败后清残留附件，防止文件叠加进同一会话）
  async function ensureHomeInput(force) {
    if (force || /\/a\/chat\/s\//.test(location.href)) {
      logMsg(force ? "开新对话（强制清理残留）" : "开新对话（回首页）");
      const btn = findNewChatButton();
      if (btn) btn.click();
      else shortcutNewChat();
      const home = await waitFor(() => !/\/a\/chat\/s\//.test(location.href), 2500);
      if (!home) logMsg("回首页等待超时，仍停留在会话页");
    }
    const input = findInput();
    if (input && input.value.trim()) {
      logMsg("首页有残留草稿，开新对话清理");
      const btn = findNewChatButton();
      if (btn) btn.click();
      else shortcutNewChat();
      await waitFor(() => {
        const el = findInput();
        return !el || !el.value.trim();
      }, 2500);
    }
  }

  async function processFile(origFile) {
    await ensureHomeInput();
    logMsg("上传开始: " + realName(origFile));
    const task = batch.tasks.find((t) => t.status === "等待");
    if (task) {
      task.status = "处理中";
      renderTaskList();
    }
    let file = origFile;
    // DeepSeek 不认 .srt，批量注入前伪装成 .txt（同单文件拖入逻辑）
    if (isSrt(file.name)) {
      file = new File([file], toTxt(file.name), { type: "text/plain" });
    }
    batch.currentFileName = file.name;
    if (!injectFile(file)) throw new Error("未找到文件输入框");
    batch.fileReady = false;
    batch.uploadId = "";
    logMsg("等待上传就绪: " + file.name);
    const ready = await waitFileReady(file.name, 30000);
    if (batch.stop) throw new Error("已停止");
    if (!ready) {
      logMsg("上传超时: " + file.name);
      throw new Error("上传未就绪（服务器繁忙或处理失败）");
    }

    // 填空（输入框已有内容则不覆盖）
    await waitFor(() => !!findInput(), 5000);
    const input = findInput();
    if (input && !input.value.trim()) {
      nativeSetter.call(input, promptText);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      logMsg("批量填空: " + promptText);
    } else {
      logMsg("输入框已有内容或未找到，跳过填空");
    }

    await sendAndConfirm();
    const sent = await Promise.race([
      waitSent(7000),
      waitFor(() => /\/a\/chat\/s\//.test(location.href), 7000),
    ]);
    if (!sent) throw new Error("发送未确认（无 completion 请求）");
    if (task) {
      task.status = "生成中";
      renderTaskList();
    }
    logMsg("已发送: " + file.name);
  }

  // 轨道默认选中项：优先英语（en / en-US / en-GB 等），否则第一条
  function defaultTrackIndex(tracks) {
    const i = tracks.findIndex((t) => /^en(-|$)/i.test(t.languageCode || ""));
    return i < 0 ? 0 : i;
  }

  // 多轨道时下拉选择（不弹系统 prompt）
  function chooseTrack(tracks) {
    return new Promise((resolve) => {
      ensureUiStyles();
      const overlay = document.createElement("div");
      overlay.className = "ds-overlay";
      const box = document.createElement("div");
      box.className = "ds-dialog";
      const title = document.createElement("div");
      title.className = "ds-dialog-title";
      title.textContent = "选择字幕轨道";
      const select = document.createElement("select");
      select.className = "ds-select";
      tracks.forEach((t, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent =
          (t.name?.simpleText || t.languageCode) +
          " (" +
          t.languageCode +
          ")" +
          (t.kind === "asr" ? " [自动]" : "");
        select.appendChild(opt);
      });
      select.value = String(defaultTrackIndex(tracks));
      const row = document.createElement("div");
      row.className = "ds-dialog-actions";
      // 关闭路径统一：Esc、点遮罩、两个按钮
      const close = (track) => {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        resolve(track);
      };
      function onKey(e) {
        if (e.key === "Escape") close(null);
      }
      document.addEventListener("keydown", onKey);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close(null);
      });
      const mkBtn = (text, primary, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ds-btn";
        if (primary) b.dataset.primary = "1";
        b.textContent = text;
        b.addEventListener("click", onClick);
        return b;
      };
      row.appendChild(mkBtn("取消", false, () => close(null)));
      row.appendChild(mkBtn("下载", true, () => close(tracks[Number(select.value)])));
      box.appendChild(title);
      box.appendChild(select);
      box.appendChild(row);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
      select.focus();
    });
  }

  // === 任务列表（面板内）===
  // 任务状态 → 颜色类（样式见 UI_CSS #ds-tasklist）
  const TASK_STATUS_CLASS = {
    完成: "is-done",
    失败: "is-fail",
    生成中: "is-run",
    处理中: "is-work",
  };

  function renderTaskList() {
    const list = document.getElementById("ds-tasklist");
    if (!list) return;
    list.innerHTML = "";
    batch.tasks.forEach((t, i) => {
      const row = document.createElement("div");
      row.className =
        "ds-task" + (TASK_STATUS_CLASS[t.status] ? " " + TASK_STATUS_CLASS[t.status] : "");
      row.textContent = i + 1 + ". " + t.name + (t.status === "等待" ? "" : "  " + t.status);
      list.appendChild(row);
    });
  }

  function setBatchBtnState() {
    const btn = document.getElementById("ds-batch-btn");
    if (!btn) return;
    if (batch.running) {
      btn.disabled = false;
      btn.textContent = "停止处理";
      btn.dataset.mode = "stop";
      return;
    }
    btn.dataset.mode = "run";
    if (batch.tasks.length && batch.pendingFiles?.length) {
      btn.textContent = "开始处理（" + batch.tasks.length + "）";
      return;
    }
    btn.textContent = "批量上传 MD/SRT";
  }

  function stopBatch() {
    // 停止批量：剩余任务标记已停止，本次批次作废（需重新选文件）
    batch.stop = true;
    batch.running = false;
    batch.pendingFiles = null; // 已停止的批次作废，重新选文件
    batch.tasks.forEach((t) => {
      if (t.status === "处理中" || t.status === "生成中" || t.status === "等待") {
        t.status = "已停止";
      }
    });
    renderTaskList();
    setBatchBtnState();
    logMsg("已停止，剩余任务未处理");
    panelNotice("已停止，剩余任务未处理", true);
  }

  function clearTasks() {
    batchPreviewActive = false;
    batch.pendingFiles = null;
    logMsg("任务列表已清空");
    batch.tasks = [];
    const box = document.getElementById("ds-taskbox");
    if (box) box.style.display = "none";
    setBatchBtnState();
  }

  function showBatchPreview(files) {
    batchPreviewActive = true;
    batch.pendingFiles = files;
    logMsg("预览 " + files.length + " 个文件");
    batch.tasks = files.map((f) => ({ name: realName(f), status: "等待" }));
    const box = document.getElementById("ds-taskbox");
    if (box) box.style.display = "block";
    renderTaskList();
    setBatchBtnState();
  }

  let sidebarBaseline = 0; // 批量开始前的历史「新对话」会话数，不计入并发闸
  let lastNewChatCount = 0;

  function countNewChatSessions() {
    return Math.max(
      0,
      [...document.querySelectorAll('a[href*="/a/chat/s/"]')].filter((l) =>
        /新对话/.test(l.innerText || ""),
      ).length - sidebarBaseline,
    );
  }

  // 侧边栏「新对话」会话数 = 真实进行中任务数（处理中 + 生成中）。
  // 生成完成时 DeepSeek 自动把标题改为内容摘要，计数减少 → 标记一个任务完成。
  let sidebarObserver = null;
  function startSidebarCounter() {
    if (sidebarObserver) sidebarObserver.disconnect();
    lastNewChatCount = countNewChatSessions();
    sidebarObserver = new MutationObserver(() => {
      const c = countNewChatSessions();
      if (c === lastNewChatCount) return;
      logMsg("侧边栏计数: " + lastNewChatCount + " → " + c);
      const delta = lastNewChatCount - c;
      lastNewChatCount = c;
      for (let i = 0; i < delta; i++) {
        const t = batch.tasks.find((t) => t.status === "生成中");
        if (t) {
          t.status = "完成";
          renderTaskList();
        }
      }
    });
    sidebarObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // 批量主流程：排队 + 并发闸 + 失败记录。完成标记由 sidebarObserver 驱动。
  async function runBatch(files) {
    if (batch.running) return;
    batchPreviewActive = false;
    batch.running = true;
    batch.stop = false;
    batch.queue = [...files];
    batch.total = files.length;
    batch.done = 0;
    batch.failed = 0;
    batch.logs = [];
    const logBox = document.getElementById("ds-log");
    if (logBox) logBox.innerHTML = "";
    sidebarBaseline = countNewChatSessions(); // 历史「新对话」会话（用户手动开的）不计入并发
    logMsg("侧边栏基线: " + sidebarBaseline);
    lastNewChatCount = 0;
    startSidebarCounter();
    setBatchBtnState();
    logMsg("开始，共 " + batch.queue.length + " 个文件（并发 2）");
    while (batch.queue.length && !batch.stop) {
      // 并发闸：等侧边栏进行中会话 < 2。等待时提示当前占用。
      const cur = countNewChatSessions();
      if (cur >= MAX_CONCURRENT) {
        logMsg(
          "排队等待: 当前 " +
            cur +
            "/" +
            MAX_CONCURRENT +
            " 会话进行中（剩余 " +
            batch.queue.length +
            " 个文件）",
        );
      }
      await waitFor(() => countNewChatSessions() < MAX_CONCURRENT || batch.stop, 3600 * 1000);
      if (batch.stop) break;
      const file = batch.queue.shift();
      logMsg("出队: " + realName(file) + "（剩余 " + batch.queue.length + " 个）");
      batch.rateLimited = false;
      try {
        await processFile(file);
        batch.done++;
        logMsg("完成 " + batch.done + "/" + batch.total);
      } catch (e) {
        if (batch.stop) break;
        // 限流：放回队首等 60s 重试，最多 5 次，避免整批作废
        if (batch.rateLimited && (file.__retries || 0) < 5) {
          file.__retries = (file.__retries || 0) + 1;
          batch.queue.unshift(file);
          const t = batch.tasks.find((t) => t.name === realName(file) && t.status === "处理中");
          if (t) {
            t.status = "等待";
            renderTaskList();
          }
          logMsg(
            "限流重试: " + realName(file) + " 放回队首，60s 后第 " + file.__retries + " 次重试",
          );
          // 清理本次残留附件/草稿，防止下次注入叠加
          try {
            await ensureHomeInput(true);
          } catch (e2) {
            logMsg("限流清理异常: " + e2.message);
          }
          await waitFor(() => batch.stop, 60000);
          continue;
        }
        batch.failed++;
        batch.lastError = e.message + "（" + file.name + "）";
        const failedTask = batch.tasks.find((t) => t.status === "处理中");
        if (failedTask) {
          failedTask.status = "失败";
          renderTaskList();
        }
        logMsg("失败: " + file.name + " - " + e.message);
        // 失败后强制开新对话，清掉残留附件/草稿，防止下一个文件叠加进同一会话
        try {
          await ensureHomeInput(true);
        } catch (e2) {
          logMsg("失败后清理异常: " + e2.message);
        }
        // 确认异常附件提示已消失；仍残留则等几秒再验一次（服务器繁忙时提示可能延迟消失）
        const errGone = await waitFor(
          () => !document.body.innerText.includes("请删除异常文件"),
          8000,
        );
        if (!errGone) logMsg("警告：异常文件提示未清除，下一个文件可能发送失败");
      }
    }
    await waitFor(() => countNewChatSessions() === 0 || batch.stop, 7200 * 1000);
    batch.running = false;
    logMsg("结束：成功 " + batch.done + " 失败 " + batch.failed + (batch.stop ? "（已停止）" : ""));
    setBatchBtnState();
  }

  function pickBatchFiles() {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = ".md,.srt";
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", () => {
      const files = [...input.files];
      input.remove();
      if (!files.length) return;
      showBatchPreview(files);
    });
    input.click();
  }

  // 拦截 DeepSeek 附件按钮选中的文件：选多个 .md/.srt 时截住，不进 DeepSeek 附件区，直接批量处理。
  // 单文件走原流程（自动填空 + 手动发送），互不干扰。capture 阶段先于 React 监听。
  document.addEventListener(
    "change",
    (e) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement) || t.type !== "file" || t.hasAttribute("data-batch"))
        return;
      const files = [...t.files];
      if (files.length < 2) return;
      // 先锁批量预览再访问文件名（getter 会触发自动填空，此时 showBatchPreview 还没跑）
      batchPreviewActive = true;
      // 用原始名判扩展名：.srt 被伪装 getter 读成 .txt，直接用 f.name 会误判为非字幕
      if (!files.every((f) => /(\.md|\.srt)$/i.test(realName(f)))) {
        batchPreviewActive = false;
        return;
      }
      logMsg("拦截批量文件选择: " + files.length + " 个");
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      showBatchPreview(files);
    },
    true,
  );

  // === 网络钩子（全站生效）===
  // DeepSeek 靠它拿上传/发送信号，YouTube 靠它缓存带 pot 的 timedtext URL。

  // pot token 捕获：YT 播放字幕时自己请求 api/timedtext（带 pot），从 XHR 响应 URL 提取缓存
  const timedtextUrlCache = new Map(); // videoId -> 完整 timedtext URL（含 pot，YT 自己请求的）
  const timedtextWaiters = new Map(); // videoId -> [resolve]，cacheTimedtextUrl 时直接 resolve（事件驱动）
  (function hookYoutubeNetwork() {
    function cacheTimedtextUrl(url) {
      try {
        if (url.includes("api/timedtext")) {
          const u = new URL(url);
          const v = u.searchParams.get("v");
          if (v) {
            timedtextUrlCache.set(v, url);
            const ws = timedtextWaiters.get(v);
            if (ws?.length) {
              timedtextWaiters.delete(v);
              ws.forEach((r) => r(url));
            }
          }
        }
      } catch (e) {
        logMsg("timedtext URL 缓存异常: " + e.message);
      }
    }

    // XHR 钩子（DeepSeek 与 YouTube 共用）
    const xhrProto = unsafeWindow.XMLHttpRequest?.prototype;
    if (xhrProto) {
      const origOpen = xhrProto.open;
      const origSend = xhrProto.send;
      xhrProto.open = function (method, url) {
        this.__ytSrtUrl = String(url);
        return origOpen.apply(this, arguments);
      };
      xhrProto.send = function () {
        try {
          const url = String(this.responseURL || this.__ytSrtUrl || "");
          // completion 请求发出 = 消息已成功发送（比 URL 跳转更可靠）
          if (url.includes("/api/v0/chat/completion") && batch.running) {
            batch.sent = true;
            notifySent();
            logMsg("completion 请求已发出");
          }
          this.addEventListener("load", () => {
            const url = this.responseURL || this.__ytSrtUrl || "";
            cacheTimedtextUrl(url);
            handleDeepSeekSignals(url, this);
          });
        } catch (e) {
          // XHR 包装失败 = 信号系统整体失效（sent/fetch/upload 全无），必须暴露
          logMsg("XHR 包装异常: " + e.message);
        }
        return origSend.apply(this, arguments);
      };
    }
  })();

  // === YouTube 字幕下载（仅 www.youtube.com 生效）===

  // 播放器私有 API（getPlayerResponse）在沙箱不可用，改用 unsafeWindow 读页面全局。
  // SPA 切换视频后 ytInitialPlayerResponse 可能过期，用 videoId 字段校验。
  function getYoutubeVideoId() {
    return new URLSearchParams(location.search).get("v");
  }

  function getPlayerResponse() {
    const pr = unsafeWindow.ytInitialPlayerResponse;
    if (!pr?.videoDetails) return null;
    const videoId = getYoutubeVideoId();
    if (videoId && pr.videoDetails.videoId !== videoId) return null;
    return pr;
  }

  // 确保字幕开启，触发 YT 发出 timedtext 请求（等按钮出现，等状态切换）
  async function ensureSubtitlesOn() {
    for (let i = 0; i < 10; i++) {
      const btn = document.querySelector(".ytp-subtitles-button");
      if (btn) {
        if (btn.getAttribute("aria-pressed") !== "true") {
          btn.click();
          // 等状态切换（最多 2s）
          for (let j = 0; j < 10; j++) {
            await new Promise((r) => setTimeout(r, 200));
            if (btn.getAttribute("aria-pressed") === "true") return;
          }
        }
        return;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  function waitForTimedtextUrl(videoId) {
    return new Promise((resolve) => {
      const existing = timedtextUrlCache.get(videoId);
      if (existing) return resolve(existing);
      const ws = timedtextWaiters.get(videoId) || [];
      ws.push(resolve);
      timedtextWaiters.set(videoId, ws);
      // 超时兜底：6s 没等到就放弃（事件源 = YT 播放器发 timedtext 请求的 XHR load）
      setTimeout(() => {
        const arr = timedtextWaiters.get(videoId) || [];
        const idx = arr.indexOf(resolve);
        if (idx >= 0) arr.splice(idx, 1);
        if (!arr.length) timedtextWaiters.delete(videoId);
        resolve(null);
      }, 6000);
    });
  }

  function formatTimestamp(ms) {
    const safe = Math.max(0, Math.floor(ms));
    const h = String(Math.floor(safe / 3600000)).padStart(2, "0");
    const m = String(Math.floor((safe % 3600000) / 60000)).padStart(2, "0");
    const s = String(Math.floor((safe % 60000) / 1000)).padStart(2, "0");
    const msPart = String(safe % 1000).padStart(3, "0");
    return h + ":" + m + ":" + s + "," + msPart;
  }

  function buildSrt(events) {
    const lines = [];
    events.forEach((event, index) => {
      const text = (event.segs || [])
        .map((seg) => (seg.utf8 || "").replace(/\s+/g, " ").trim())
        .join(" ")
        .trim();
      if (!text) return;

      const start = event.tStartMs || 0;
      const end = start + (event.dDurationMs || 0);
      lines.push(
        index + 1 + "\n" + formatTimestamp(start) + " --> " + formatTimestamp(end) + "\n" + text,
      );
    });
    return lines.join("\n\n");
  }

  function sanitizeFilename(name) {
    return (
      name
        .split("")
        .filter((c) => c.charCodeAt(0) >= 32) // 剔控制字符
        .join("")
        .replace(/[<>:"/\\|?*]/g, " ")
        .replace(/\s+/g, " ")
        .trim() || "youtube-subtitles"
    );
  }

  function downloadSrt(srt, filename) {
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // 生成 SRT 并触发下载；closeAfter 时尝试关闭标签页
  function finishDownload(events, closeAfter, title) {
    const srt = buildSrt(events);
    // SPA 切换后无播放器数据时用页面标题兜底
    const base = title || document.title.replace(/ - YouTube$/, "").trim() || getYoutubeVideoId();
    downloadSrt(srt, sanitizeFilename(base) + ".srt");
    if (closeAfter) {
      window.close();
      // 浏览器禁止关闭用户打开的标签页时，页面还在，此时提示
      setTimeout(() => {
        if (!window.closed) alert("浏览器不允许自动关闭页面，请手动关闭标签");
      }, 800);
    }
  }

  // 开字幕触发 YT 自己的 timedtext 请求，复用其完整 URL（含 pot）下载；成功返回 true
  async function tryCachedTimedtext(videoId, closeAfter, title) {
    await ensureSubtitlesOn();
    const u = await waitForTimedtextUrl(videoId);
    if (!u) {
      logMsg("YT timedtext 6s 内未捕获");
      return false;
    }
    try {
      const r = await fetch(u);
      if (!r.ok) return false;
      const events = JSON.parse(await r.text()).events || [];
      if (events.length > 0) {
        logMsg("YT timedtext 缓存路径: " + events.length + " 条字幕事件");
        finishDownload(events, closeAfter, title);
        return true;
      }
    } catch {}
    return false;
  }

  async function onDownload(button, closeAfter) {
    button.disabled = true;
    button.textContent = "获取中";
    try {
      const playerResponse = getPlayerResponse();
      if (!playerResponse) {
        // SPA 切换视频后 ytInitialPlayerResponse 不更新 → 降级：
        // 触发字幕，复用 YT 自己的 timedtext 请求 URL（含 pot），不需要播放器数据
        logMsg("YT 下载: 播放器数据过期（SPA 切换），改用 timedtext 缓存路径");
        if (await tryCachedTimedtext(getYoutubeVideoId(), closeAfter)) return;
        logMsg("YT 下载: 未获取到播放器数据（无 timedtext 缓存）");
        alert("未获取到播放器数据，请刷新页面后重试");
        return;
      }
      const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      logMsg(
        "YT 下载: " +
          tracks.length +
          " 条字幕轨道（视频: " +
          (playerResponse.videoDetails?.title || "?").slice(0, 40) +
          "）",
      );
      if (tracks.length === 0) {
        alert("该视频没有可用字幕");
        return;
      }

      let track = tracks[0];
      if (tracks.length > 1) {
        track = await chooseTrack(tracks);
        if (!track) return;
        logMsg("YT 下载: 选择轨道 " + (track.name?.simpleText || track.languageCode));
      }

      const url = new URL(track.baseUrl);
      url.searchParams.set("fmt", "json3");

      let response = await fetch(url);
      let text = await response.text();
      logMsg("YT 字幕接口: HTTP " + response.status + " 长度 " + text.length);

      // 200 但空内容 = 需要 pot token。开字幕触发 YT 自己的 timedtext 请求，
      // 直接复用 YT 正在用的完整 URL（含 pot 和全部参数），比拼接 pot 可靠
      if (response.ok && !text.trim()) {
        logMsg("YT 字幕接口返回空，尝试开启字幕获取 pot token 版 URL");
        if (
          await tryCachedTimedtext(
            playerResponse?.videoDetails?.videoId,
            closeAfter,
            playerResponse?.videoDetails?.title,
          )
        ) {
          return;
        }
        logMsg("YT timedtext 缓存未命中，回退常规路径");
      }

      if (!response.ok) {
        throw new Error(
          response.status === 403 ? "字幕接口被限流（403）" : "HTTP " + response.status,
        );
      }
      if (!text.trim()) {
        throw new Error("字幕接口返回空内容，请确认字幕可用并重试");
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("接口返回异常: " + text.slice(0, 120));
      }
      const events = json.events || [];
      logMsg("YT 字幕解析: " + events.length + " 条事件");
      if (events.length === 0) {
        alert("未获取到字幕内容");
        return;
      }

      finishDownload(events, closeAfter, playerResponse?.videoDetails?.title);
      logMsg("YT 下载完成: " + (playerResponse.videoDetails?.title || "").slice(0, 40) + ".srt");
    } catch (error) {
      logMsg("YT 下载失败: " + error.message);
      alert("下载失败: " + error.message);
    } finally {
      button.disabled = false;
      button.textContent = closeAfter ? "下载并关闭" : "下载字幕";
    }
  }

  function createDownloadButton(text, closeAfter) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "yt-srt-btn";
    button.textContent = text;
    button.addEventListener("click", () => onDownload(button, closeAfter));
    return button;
  }

  function ensureYoutubeButton() {
    if (!location.hostname.endsWith("youtube.com")) return;
    if (document.getElementById("yt-srt-download-btn")) return;

    // 固定在元信息区右上角，不随标题长度/换行变化
    const fold = document.querySelector("#above-the-fold");
    if (!fold) return;
    fold.style.position = "relative";

    ensureUiStyles();
    const wrap = document.createElement("div");
    wrap.id = "yt-srt-wrap";
    const btnDownload = createDownloadButton("下载字幕", false);
    btnDownload.id = "yt-srt-download-btn";
    wrap.appendChild(btnDownload);
    wrap.appendChild(createDownloadButton("下载并关闭", true));
    fold.appendChild(wrap);
  }
  setInterval(ensureYoutubeButton, 2000);

  // 启动日志：确认脚本加载、配置与关键钩子状态（出问题先看这一行）
  logMsg(
    "SRT 助手已加载 | 自动填空 SRT/MD: " +
      autoFillEnabled +
      "/" +
      mdAutoFillEnabled +
      " | 提示词: " +
      promptText +
      " | 发送后新对话: " +
      newChatAfterSend +
      " | XHR 钩子: " +
      !!unsafeWindow.XMLHttpRequest,
  );
  if (location.hostname === "chat.deepseek.com") buildPanel();
})();
