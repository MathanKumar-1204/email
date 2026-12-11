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

for (const file of [csv, resume]) {
  file.addEventListener("change", () => {
    clearReview();
    status("");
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
    for (const row of batch.rows) {
      const item = document.createElement("details");
      const label = document.createElement("summary");
      const body = document.createElement("p");
      label.textContent = row.email + " · " + row.subject;
      body.textContent = row.body;
      item.append(label, body);
      messages.append(item);
    }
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
        entry.textContent = row.email + " · " + row.status;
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
