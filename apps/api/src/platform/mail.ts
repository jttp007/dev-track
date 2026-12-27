import { createTransport } from 'nodemailer';
import { config } from './config.ts';

const transport = createTransport({ url: config.SMTP_URL, connectionTimeout: 5000, socketTimeout: 10_000 });
export const sendMail = (mail: { to: string; subject: string; text: string }) => transport.sendMail({ from: config.MAIL_FROM, ...mail });
