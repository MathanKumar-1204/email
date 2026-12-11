# Resume Mailer

Upload a UTF-8 CSV and a PDF, review the emails, and send them from your own Gmail or Google Workspace account. Each recipient receives their own email and a copy of the resume.

## Prepare your files

- Use the CSV headers `email,subject,body`. Start with [the sample CSV](public/assets/example.csv).
- The upload screen includes a copyable prompt for generating a CSV with an AI tool that can research public recruiting addresses.
- Quote fields containing commas or line breaks. Excel's **CSV UTF-8 (Comma delimited)** format works.
- The app accepts a CSV up to 200 KB and a PDF up to 3.5 MB. It processes the recipient list in successive requests under one click, without a fixed recipient count per upload. Keep the tab open while sending. [Gmail's sending limits](https://support.google.com/mail/answer/22839) still apply.

## Set up sending

1. Enable 2-Step Verification for your Google account and create a [Google app password](https://myaccount.google.com/apppasswords). The review screen has a help popup with the same steps.
2. After previewing the files, enter that account's email address and app password. The browser submits the password for Gmail authentication during sending. The application does not persist the password or log it.
3. Watch the progress bar for Gmail-accepted messages. It updates when each group returns.

Use an app password only on a deployment you trust. The app receives it server-side to sign in to Gmail SMTP. You can revoke the password from your Google Account when you finish.

## Run locally on Windows

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m flask --app app run
```

Open [the local app](http://127.0.0.1:5000/). The app requires no `.env` file or server-side secrets.

## Deploy on Vercel

1. Import a Git repository containing the app. Set the project root to the folder containing `app.py` and select the **Flask** framework preset if prompted.
2. Deploy or redeploy. Send one test email to yourself to verify Gmail and the attachment.

If you previously configured `GMAIL_APP_PASSWORD` or `MAILER_SEND_KEY` in Vercel, remove those variables when migrating to this version. If the old private app password is no longer in use, revoke it in your Google Account.

For CLI deployment, run `npx vercel` from this folder to create or link the project. Run `npx vercel --prod` to deploy production.

See Vercel's [Flask deployment guide](https://vercel.com/docs/frameworks/backend/flask) and [SMTP documentation](https://vercel.com/kb/guide/serverless-functions-and-smtp).

## Read the results

“Accepted by Gmail” means Gmail accepted the message for delivery. It can still report a bounce later. After an interrupted or partial batch, check Gmail Sent and upload a CSV containing only recipients you still need to email. Each send is an independent operation.
