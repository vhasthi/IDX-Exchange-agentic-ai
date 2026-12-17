// Live Gmail transport (handbook nodemailer setup). Only emailCli's `send` command
// creates it, after a draft has been approved; drafting never touches it.
// EMAIL_PASSWORD is a Gmail app password (Google Account → Security → App passwords),
// not your normal Gmail password.

import nodemailer from "nodemailer";
import type { MailTransport } from "./index.js";

export function gmailTransport(): MailTransport & { from: string } {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASSWORD;
  if (!user || !pass) throw new Error("Missing EMAIL_USER or EMAIL_PASSWORD in .env (see .env.example).");
  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  return { from: user, sendMail: (msg) => transporter.sendMail(msg) };
}
