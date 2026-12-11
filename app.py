import csv
import hashlib
import io
import os
import smtplib
import ssl
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from email_validator import EmailNotValidError, validate_email
from flask import Flask, jsonify, render_template, request, send_from_directory
from werkzeug.utils import secure_filename

app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=4_000_000, MAX_FORM_PARTS=8)

CSV_LIMIT = 200_000
PDF_LIMIT = 3_500_000
SMTP_CHUNK_SIZE = 10
COLUMNS = ("email", "subject", "body")


@app.get("/")
def index():
    return render_template("index.html")


# Vercel serves public/ directly. This route also serves assets in local Flask.
@app.get("/assets/<path:filename>")
def assets(filename):
    return send_from_directory(os.path.join(app.root_path, "public", "assets"), filename)


@app.after_request
def response_headers(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    return response


@app.errorhandler(413)
def too_large(_error):
    return jsonify(error="Upload too large. Use a CSV up to 200 KB and a PDF up to 3.5 MB."), 413


def read_upload(field, extension, limit):
    upload = request.files.get(field)
    if not upload or not upload.filename.lower().endswith(extension):
        raise ValueError(f"Choose a {extension} file.")
    contents = upload.read(limit + 1)
    if not contents or len(contents) > limit:
        raise ValueError(f"The {extension} file must contain between 1 and {limit:,} bytes.")
    return contents, secure_filename(upload.filename)


def parse_csv(contents):
    reader = csv.reader(io.StringIO(contents.decode("utf-8-sig"), newline=""), strict=True)
    columns = [value.strip().lower() for value in next(reader, [])]
    if sorted(columns) != sorted(COLUMNS):
        raise ValueError("The CSV must contain exactly these headers: email, subject, body.")

    rows = []
    for values in reader:
        if not values or all(not value.strip() for value in values):
            continue
        line = reader.line_num
        if len(values) != len(columns):
            raise ValueError(f"Check the CSV record ending on line {line}. It needs three fields.")
        fields = dict(zip(columns, values))
        try:
            address = validate_email(fields["email"].strip(), check_deliverability=False)
            if address.ascii_email is None:
                raise ValueError("The mailbox needs international SMTP support.")
        except (EmailNotValidError, ValueError) as error:
            raise ValueError(f"Invalid recipient in the record ending on line {line}.") from error

        subject = fields["subject"]
        body = fields["body"]
        if not subject.strip() or len(subject) > 250 or any(ord(char) < 32 or ord(char) == 127 for char in subject):
            raise ValueError(f"Use a single-line subject of 1–250 characters on line {line}.")
        if not body.strip() or len(body) > 10_000 or "\x00" in body:
            raise ValueError(f"Use a body of 1–10,000 characters in the record ending on line {line}.")
        rows.append({"email": address.ascii_email, "subject": subject, "body": body})
    if not rows:
        raise ValueError("Add at least one email to the CSV.")
    return rows


def read_batch():
    raw_csv, _ = read_upload("csv", ".csv", CSV_LIMIT)
    pdf, filename = read_upload("resume", ".pdf", PDF_LIMIT)
    if not pdf.startswith(b"%PDF-") or not pdf.rstrip().endswith(b"%%EOF"):
        raise ValueError("The resume must be a PDF file.")
    if not filename.lower().endswith(".pdf"):
        filename = "resume.pdf"
    digest = hashlib.sha256()
    for part in (raw_csv, pdf, filename.encode()):
        digest.update(len(part).to_bytes(8, "big"))
        digest.update(part)
    return parse_csv(raw_csv), pdf, filename, digest.hexdigest()


@app.post("/preview")
def preview():
    try:
        rows, _, filename, digest = read_batch()
    except (UnicodeError, csv.Error):
        return jsonify(error="Use a valid UTF-8 CSV. Put quotes around fields with commas or line breaks."), 400
    except ValueError as error:
        return jsonify(error=str(error)), 400
    return jsonify(rows=rows, filename=filename, digest=digest)


@app.post("/send")
def send():
    if request.headers.get("X-Mailer-Request") != "send":
        return jsonify(error="Open Resume Mailer to send this batch."), 403
    try:
        sender = validate_email(request.form.get("sender", "").strip(), check_deliverability=False).ascii_email
        if sender is None:
            raise ValueError("International mailbox names are unsupported.")
    except ValueError:
        return jsonify(error="Enter a valid Gmail or Google Workspace email address."), 400

    password = "".join(request.form.get("app_password", "").split())
    if len(password) != 16 or not password.isascii() or not password.isalnum():
        return jsonify(error="Enter the 16-character Google app password."), 400

    try:
        rows, pdf, filename, digest = read_batch()
    except (ValueError, csv.Error):
        return jsonify(error="The upload is invalid. Preview your files again."), 400
    if request.form.get("digest") != digest:
        return jsonify(error="The files changed. Preview them again before sending."), 409

    try:
        offset = int(request.form.get("offset", "0"))
    except ValueError:
        return jsonify(error="Invalid position in the email list."), 400
    if not 0 <= offset < len(rows):
        return jsonify(error="Invalid position in the email list."), 400

    end = min(offset + SMTP_CHUNK_SIZE, len(rows))
    results, note = deliver(rows[offset:end], pdf, filename, sender, password)
    next_offset = end if end < len(rows) and not note else None
    return jsonify(results=results, note=note, next_offset=next_offset)


def deliver(rows, pdf, filename, sender, password):
    results = [{"email": row["email"], "status": "Not attempted"} for row in rows]
    deadline = time.monotonic() + 65
    smtp = None
    try:
        smtp = smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=8, context=ssl.create_default_context())
        smtp.login(sender, password)
        for row, result in zip(rows, results):
            if time.monotonic() >= deadline:
                return results, "The batch reached its time limit."
            message = EmailMessage()
            message["From"] = sender
            message["To"] = row["email"]
            message["Subject"] = row["subject"]
            message["Date"] = formatdate(usegmt=True)
            message["Message-ID"] = make_msgid(domain="gmail.com")
            message.set_content(row["body"], cte="quoted-printable")
            message.add_attachment(pdf, maintype="application", subtype="pdf", filename=filename)
            try:
                smtp.send_message(message, from_addr=sender, to_addrs=[row["email"]])
                result["status"] = "Accepted by Gmail"
            except smtplib.SMTPRecipientsRefused as error:
                if any(400 <= code < 500 for code, _ in error.recipients.values()):
                    result["status"] = "Temporarily refused by Gmail"
                    return results, "Gmail deferred a recipient. The batch stopped."
                result["status"] = "Recipient refused"
            except smtplib.SMTPResponseException:
                result["status"] = "Rejected by Gmail"
                return results, "Gmail rejected a message. The batch stopped."
            except (OSError, smtplib.SMTPException):
                result["status"] = "Delivery unknown"
                return results, "The connection ended during sending. Check Gmail Sent before retrying."
    except smtplib.SMTPAuthenticationError:
        return results, "Gmail rejected the credentials. Check the Gmail app password."
    except (OSError, smtplib.SMTPException):
        return results, "Could not connect to Gmail. No messages were attempted."
    finally:
        if smtp is not None:
            smtp.close()
    return results, ""
