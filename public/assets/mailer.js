const form = document.querySelector("#batch");
const csv = document.querySelector("#csv");
const resume = document.querySelector("#resume");
const preview = document.querySelector("#preview");
const review = document.querySelector("#review");
const send = document.querySelector("#send");
const credentials = document.querySelector("#credentials");
const sender = document.querySelector("#sender");
const password = document.querySelector("#app-password");
const feedback = document.querySelector("#feedback");
const outcome = document.querySelector("#outcome");
const progress = document.querySelector("#progress");
let digest = "";
let total = 0;

// Keep the stepper in sync with whichever stage of the flow is visible.
function syncStep() {
  document.body.dataset.step = !outcome.hidden ? "3" : !review.hidden ? "2" : "1";
}
new MutationObserver(syncStep).observe(review, { attributes: true, attributeFilter: ["hidden"] });
new MutationObserver(syncStep).observe(outcome, { attributes: true, attributeFilter: ["hidden"] });

function statusClass(text) {
  if (text === "Accepted by Gmail") return "status-ok";
  if (text === "Recipient refused" || text === "Rejected by Gmail") return "status-bad";
  if (text === "Not attempted") return "";
  return "status-warn";
}

// Hero choreography. Everything lands on a 120 BPM grid: one beat is 500 ms,
// one loop is 16 beats. Rows send on beats 2, 4, 6, 8 and 10; the headline
// word changes on every downbeat of a bar (beats 0, 4, 8 and 12).
(function heroLoop() {
  const rows = [...document.querySelectorAll(".stage-rows li")];
  const words = [...document.querySelectorAll(".rotator-word")];
  const meter = document.querySelector(".device-meter-fill");
  const count = document.querySelector(".count-now");
  const pdf = document.querySelector(".stage-chip-pdf");
  if (!rows.length || !meter) return;
  const BEAT = 500;
  const sendBeats = [2, 4, 6, 8, 10];
  let beat = 0;
  let word = 0;
  let sent = 0;

  function reset() {
    sent = 0;
    for (const row of rows) {
      row.classList.remove("is-sent", "is-hit");
      row.querySelector(".pill").textContent = "Queued";
    }
    meter.style.setProperty("--fill", 0);
    count.textContent = "0";
  }

  function sendRow(row) {
    row.classList.add("is-sent");
    row.classList.remove("is-hit");
    void row.offsetWidth; // restart the hit animation on every loop
    row.classList.add("is-hit");
    row.querySelector(".pill").textContent = "Accepted ✓";
    sent++;
    meter.style.setProperty("--fill", sent / rows.length);
    count.textContent = String(sent);
    pdf.classList.remove("is-pulse");
    void pdf.offsetWidth;
    pdf.classList.add("is-pulse");
  }

  function nextWord() {
    const current = words[word];
    word = (word + 1) % words.length;
    const next = words[word];
    current.classList.remove("is-current");
    next.classList.add("is-current");
  }

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    rows.forEach((row) => {
      row.classList.add("is-sent");
      row.querySelector(".pill").textContent = "Accepted ✓";
    });
    meter.style.setProperty("--fill", 1);
    count.textContent = String(rows.length);
    return;
  }

  // Start after the entrance animation settles (two beats in).
  setTimeout(() => {
    setInterval(() => {
      if (document.hidden) return;
      const step = beat % 16;
      if (step === 0) reset();
      const index = sendBeats.indexOf(step);
      if (index !== -1) sendRow(rows[index]);
      if (step % 4 === 0 && beat > 0) nextWord();
      beat++;
    }, BEAT);
  }, BEAT * 2);
})();

function status(message, error = false) {
  feedback.textContent = message;
  feedback.toggleAttribute("data-error", error);
}

function lock(busy) {
  csv.disabled = resume.disabled = preview.disabled = send.disabled = busy;
  credentials.disabled = busy || review.hidden;
}

function clearReview() {
  digest = "";
  review.hidden = true;
  credentials.disabled = true;
}

async function post(url, fields = {}) {
  const data = new FormData();
  data.set("csv", csv.files[0]);
  data.set("resume", resume.files[0]);
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  lock(true);
  const headers = url === "/send" ? { "X-Mailer-Request": "send" } : {};
  const response = await fetch(url, { method: "POST", body: data, headers });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Request failed (HTTP " + response.status + ").");
  return result;
}

for (const trigger of document.querySelectorAll("[data-dialog]")) {
  trigger.addEventListener("click", () => document.getElementById(trigger.dataset.dialog).showModal());
}

document.querySelector("#copy-prompt").addEventListener("click", async () => {
  const prompt = document.querySelector("#csv-prompt");
  const copyStatus = document.querySelector("#copy-status");
  try {
    await navigator.clipboard.writeText(prompt.value);
    copyStatus.textContent = "Prompt copied.";
  } catch {
    prompt.focus();
    prompt.select();
    copyStatus.textContent = "Prompt selected. Use your device’s copy command.";
  }
});

function isFileDrag(event) {
  return event.dataTransfer.types.includes("Files");
}

for (const eventName of ["dragover", "drop"]) {
  document.addEventListener(eventName, (event) => {
    if (isFileDrag(event)) event.preventDefault();
  });
}

for (const input of [csv, resume]) {
  const zone = input.closest(".drop-zone");
  const name = zone.querySelector(".file-name");
  const initialName = name.textContent;
  const browse = zone.querySelector(".browse");
  const initialBrowse = browse.cloneNode(true);
  const extension = input.accept.split(",")[0];
  let dragDepth = 0;

  function fileError(file) {
    if (!file.name.toLowerCase().endsWith(extension)) return "Choose a " + extension + " file for this field.";
    if (file.size === 0) return "The file is empty. Choose another " + extension + " file.";
    if (file.size > Number(input.dataset.maxSize)) {
      return "The file exceeds the " + (input === csv ? "200 KB CSV" : "3.5 MB PDF") + " limit.";
    }
    return "";
  }

  input.addEventListener("change", () => {
    const file = input.files[0];
    const error = file ? fileError(file) : "";
    if (error) input.value = "";
    const selected = input.files[0];
    name.textContent = selected ? selected.name : initialName;
    if (selected) browse.textContent = "Click or drop to replace";
    else browse.replaceChildren(...initialBrowse.cloneNode(true).childNodes);
    zone.classList.toggle("has-file", Boolean(selected));
    clearReview();
    status(error, Boolean(error));
  });

  zone.addEventListener("dragenter", (event) => {
    if (!isFileDrag(event) || input.disabled) return;
    dragDepth++;
    zone.classList.add("is-dragging");
  });

  zone.addEventListener("dragover", (event) => {
    if (isFileDrag(event)) event.dataTransfer.dropEffect = input.disabled ? "none" : "copy";
  });

  zone.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) zone.classList.remove("is-dragging");
  });

  zone.addEventListener("drop", (event) => {
    if (!isFileDrag(event)) return;
    dragDepth = 0;
    zone.classList.remove("is-dragging");
    if (input.disabled) return;

    const files = event.dataTransfer.files;
    const error = files.length === 1 ? fileError(files[0]) : "Drop one file in each upload area.";
    if (error) {
      status(error, true);
      return;
    }
    input.files = files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

preview.addEventListener("click", async () => {
  clearReview();
  if (!form.reportValidity()) return;
  outcome.hidden = true;
  status("Checking your files…");
  try {
    const batch = await post("/preview");
    const messages = document.querySelector("#messages");
    messages.replaceChildren();
    batch.rows.forEach((row, index) => {
      const item = document.createElement("details");
      const label = document.createElement("summary");
      const avatar = document.createElement("span");
      const head = document.createElement("span");
      const to = document.createElement("span");
      const subject = document.createElement("span");
      const body = document.createElement("p");
      item.style.setProperty("--i", index);
      avatar.className = "msg-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = row.email.charAt(0);
      head.className = "msg-head";
      to.className = "msg-to";
      to.textContent = row.email;
      subject.className = "msg-subject";
      subject.textContent = row.subject;
      head.append(to, subject);
      label.append(avatar, head);
      body.className = "msg-body";
      body.textContent = row.body;
      item.append(label, body);
      messages.append(item);
    });
    document.querySelector("#attachment").textContent = "Attachment for every email: " + batch.filename;
    send.textContent = "Send " + batch.rows.length + (batch.rows.length === 1 ? " email" : " emails");
    digest = batch.digest;
    total = batch.rows.length;
    review.hidden = false;
    document.querySelector("#review-title").focus();
    status("");
  } catch (error) {
    status(error.message, true);
  } finally {
    lock(false);
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!digest || send.disabled) return;
  const results = document.querySelector("#results");
  const report = document.querySelector("#summary");
  const account = sender.value;
  const appPassword = password.value;
  password.value = "";
  results.replaceChildren();
  progress.max = total;
  progress.value = 0;
  report.textContent = "Gmail accepted 0 of " + total + " emails.";
  outcome.hidden = false;
  let accepted = 0;
  let reported = 0;
  let offset = 0;
  try {
    while (offset !== null) {
      status("Sending through Gmail. " + reported + " of " + total + " results received. Keep this page open.");
      const batch = await post("/send", { digest, sender: account, app_password: appPassword, offset });
      for (const row of batch.results) {
        const entry = document.createElement("li");
        const email = document.createElement("span");
        const badge = document.createElement("span");
        entry.style.setProperty("--i", results.children.length);
        email.className = "result-email";
        email.textContent = row.email;
        badge.className = "status " + statusClass(row.status);
        badge.textContent = row.status;
        entry.append(email, badge);
        results.append(entry);
        if (row.status === "Accepted by Gmail") accepted++;
        reported++;
      }
      progress.value = accepted;
      report.textContent = ("Gmail accepted " + accepted + " of " + total + " emails. " + batch.note).trim();
      if (batch.note && reported < total) {
        report.textContent += " The last " + (total - reported) + " emails were not attempted.";
      }
      offset = batch.next_offset;
    }
    clearReview();
    outcome.hidden = false;
    document.querySelector("#outcome-title").focus();
    status("");
  } catch (error) {
    if (!reported && !error.message.startsWith("Request failed") && !(error instanceof TypeError)) {
      outcome.hidden = true;
    }
    if (reported || error instanceof TypeError || error.message.startsWith("Request failed")) {
      clearReview();
    }
    status(error.message + " If sending may have started, check Gmail Sent before retrying.", true);
  } finally {
    lock(false);
  }
});
