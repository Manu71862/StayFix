const SibApiV3Sdk = require("@getbrevo/brevo");

const client = new SibApiV3Sdk.TransactionalEmailsApi();

client.setApiKey(
    SibApiV3Sdk.TransactionalEmailsApiApiKeys.apiKey,
    process.env.BREVO_API_KEY
);

async function sendEmail(to, subject, htmlContent) {
    const email = new SibApiV3Sdk.SendSmtpEmail();

    email.sender = {
        name: "StayFix",
        email: process.env.BREVO_SENDER_EMAIL
    };

    email.to = [{ email: to }];
    email.subject = subject;
    email.htmlContent = htmlContent;

    return await client.sendTransacEmail(email);
}

module.exports = { sendEmail };