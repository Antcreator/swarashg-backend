const fmt = (v) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', minimumFractionDigits: 0 }).format(v || 0);

// ✅ Date only — Nairobi timezone
const fd = (d) => d
  ? new Date(d).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      timeZone: 'Africa/Nairobi',
    })
  : '—';

// ✅ Date + time — Nairobi timezone
const fdt = (d) => d
  ? new Date(d).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
      timeZone: 'Africa/Nairobi',
    })
  : '—';

// ─────────────────────────────────────────────
//  DESIGN TOKENS
// ─────────────────────────────────────────────
const T = {
  ink:       '#0f172a',
  inkMid:    '#475569',
  inkLight:  '#94a3b8',
  surface:   '#ffffff',
  canvas:    '#f1f5f9',
  border:    '#e2e8f0',

  // Brand
  brand:       '#14532d',
  brandDark:   '#0b3b20',
  brandAccent: '#16a34a',
  gold:        '#fbbf24',

  // Semantic
  green:  '#15803d', greenBg:  '#f0fdf4', greenBorder:  '#bbf7d0',
  blue:   '#1d4ed8', blueBg:   '#eff6ff', blueBorder:   '#bfdbfe',
  amber:  '#b45309', amberBg:  '#fffbeb', amberBorder:  '#fde68a',
  red:    '#b91c1c', redBg:    '#fef2f2', redBorder:    '#fecaca',
  purple: '#6d28d9', purpleBg: '#f5f3ff', purpleBorder: '#ddd6fe',

  fontBase: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`,
  fontMono: `'SFMono-Regular', Consolas, 'Courier New', monospace`,
};

// Light tint for the header pill, keyed by accent colour (email clients ignore #rrggbbaa)
const TINT = {
  [T.green]: T.greenBg, [T.blue]: T.blueBg, [T.amber]: T.amberBg, [T.red]: T.redBg,
  [T.purple]: T.purpleBg, [T.brandAccent]: T.greenBg,
};
const tintOf = (c) => TINT[c] || T.canvas;

// ─────────────────────────────────────────────
//  BASE LAYOUT
// ─────────────────────────────────────────────
const layout = (content, opts = {}) => {
  const { accentColor = T.brandAccent, badgeLabel = 'Notification' } = opts;
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' });
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
</head>
<body style="margin:0;padding:0;background-color:${T.canvas};-webkit-text-size-adjust:100%;font-family:${T.fontBase}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${T.canvas};padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
        style="max-width:600px;width:100%;background:${T.surface};border:1px solid ${T.border};border-radius:16px;overflow:hidden">

        <!-- BRAND BAR -->
        <tr>
          <td style="background:${T.brand};padding:20px 32px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="vertical-align:middle">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                    ${process.env.LOGO_URL
                      ? `<td style="width:42px;height:42px"><img src="${process.env.LOGO_URL}" width="42" height="42" alt="Swara SHG"
                              style="display:block;width:42px;height:42px;border-radius:10px;background:#ffffff;object-fit:contain"></td>`
                      : `<td style="width:38px;height:38px;background:${T.gold};border-radius:10px;text-align:center;
                               font-family:${T.fontBase};font-size:20px;font-weight:800;color:${T.brandDark};line-height:38px">S</td>`}
                    <td style="padding-left:12px;font-family:${T.fontBase};color:#ffffff">
                      <div style="font-size:17px;font-weight:700;letter-spacing:-0.01em;line-height:1.2">Swara SHG</div>
                      <div style="font-size:11px;color:#bbf7d0;letter-spacing:0.06em;text-transform:uppercase;margin-top:2px">Self Help Group</div>
                    </td>
                  </tr></table>
                </td>
                <td align="right" style="vertical-align:middle;font-family:${T.fontBase};font-size:12px;color:#bbf7d0">${today}</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr><td style="height:4px;background:${accentColor};line-height:4px;font-size:0">&nbsp;</td></tr>

        <!-- TITLE -->
        <tr>
          <td style="padding:30px 32px 0">
            <span style="display:inline-block;background:${tintOf(accentColor)};color:${accentColor};border-radius:999px;
                         padding:5px 12px;font-family:${T.fontBase};font-size:11px;font-weight:700;
                         letter-spacing:0.08em;text-transform:uppercase">${badgeLabel}</span>
          </td>
        </tr>

        <!-- BODY -->
        <tr>
          <td style="padding:16px 32px 30px">
            ${content}
          </td>
        </tr>

        <!-- FOOTER -->
        <tr>
          <td style="background:#f8fafc;border-top:1px solid ${T.border};padding:20px 32px">
            <p style="margin:0;font-family:${T.fontBase};font-size:12px;color:${T.inkLight};line-height:1.6">
              This is an automated message from Swara SHG. Please do not reply to this email.<br>
              &copy; ${new Date().getFullYear()} Swara Self Help Group
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

// ─────────────────────────────────────────────
//  COMPONENTS
// ─────────────────────────────────────────────

/** Opening salutation */
const greeting = (name) =>
  `<p style="margin:0 0 14px;font-family:${T.fontBase};font-size:22px;font-weight:700;color:${T.ink};letter-spacing:-0.01em;line-height:1.3">
    Hello ${name},
  </p>`;

/** Body paragraph */
const para = (html, style = '') =>
  `<p style="margin:0 0 16px;font-family:${T.fontBase};font-size:15px;color:${T.inkMid};line-height:1.65;${style}">${html}</p>`;

/** Key-value data table */
const dataTable = (rows, opts = {}) => {
  const { borderColor = T.border } = opts;
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="border:1px solid ${borderColor};border-radius:12px;margin:20px 0;border-collapse:separate;overflow:hidden">
    ${rows.map(([label, value], i) => `
    <tr>
      <td style="padding:13px 18px;font-family:${T.fontBase};font-size:13px;color:${T.inkMid};
                 ${i < rows.length - 1 ? `border-bottom:1px solid ${T.border};` : ''}width:45%">${label}</td>
      <td align="right" style="padding:13px 18px;font-family:${T.fontBase};font-size:14px;font-weight:600;color:${T.ink};
                 ${i < rows.length - 1 ? `border-bottom:1px solid ${T.border};` : ''}">${value}</td>
    </tr>`).join('')}
  </table>`;
};

/** Hero stat block */
const heroStat = (label, value, opts = {}) => {
  const { color = T.green, bg = T.greenBg, border = T.greenBorder } = opts;
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="background:${bg};border:1px solid ${border};border-radius:14px;margin:20px 0">
    <tr>
      <td style="padding:22px 24px;text-align:center">
        <p style="margin:0;font-family:${T.fontBase};font-size:12px;font-weight:600;
                   letter-spacing:0.08em;text-transform:uppercase;color:${color}">${label}</p>
        <p style="margin:8px 0 0;font-family:${T.fontBase};font-size:38px;font-weight:800;
                   color:${color};letter-spacing:-0.02em;line-height:1.1">${value}</p>
      </td>
    </tr>
  </table>`;
};

/** Two-column split stat */
const splitStat = (left, right) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0">
    <tr>
      <td width="48%" style="background:${T.greenBg};border:1px solid ${T.greenBorder};
                               border-radius:14px;padding:18px;text-align:center;vertical-align:top">
        <p style="margin:0;font-family:${T.fontBase};font-size:11px;font-weight:600;
                   letter-spacing:0.08em;text-transform:uppercase;color:${T.green}">${left.label}</p>
        <p style="margin:8px 0 4px;font-family:${T.fontBase};font-size:24px;font-weight:800;
                   color:${T.green};letter-spacing:-0.02em">${left.value}</p>
        ${left.sub ? `<p style="margin:0;font-family:${T.fontBase};font-size:11px;color:${T.inkMid}">${left.sub}</p>` : ''}
      </td>
      <td width="4%"></td>
      <td width="48%" style="background:${T.blueBg};border:1px solid ${T.blueBorder};
                               border-radius:14px;padding:18px;text-align:center;vertical-align:top">
        <p style="margin:0;font-family:${T.fontBase};font-size:11px;font-weight:600;
                   letter-spacing:0.08em;text-transform:uppercase;color:${T.blue}">${right.label}</p>
        <p style="margin:8px 0 4px;font-family:${T.fontBase};font-size:24px;font-weight:800;
                   color:${T.blue};letter-spacing:-0.02em">${right.value}</p>
        ${right.sub ? `<p style="margin:0;font-family:${T.fontBase};font-size:11px;color:${T.inkMid}">${right.sub}</p>` : ''}
      </td>
    </tr>
  </table>`;

/** Alert / notice block */
const alert = (title, body, opts = {}) => {
  const { color = T.amber, bg = T.amberBg, border = T.amberBorder, icon = '⚠️' } = opts;
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="background:${bg};border:1px solid ${border};border-left:4px solid ${color};
           border-radius:12px;margin:20px 0">
    <tr>
      <td style="padding:16px 18px">
        <p style="margin:0 0 6px;font-family:${T.fontBase};font-size:14px;font-weight:700;
                   color:${color}">${icon}&nbsp;&nbsp;${title}</p>
        <p style="margin:0;font-family:${T.fontBase};font-size:13px;color:${T.inkMid};line-height:1.6">${body}</p>
      </td>
    </tr>
  </table>`;
};

/** Credentials block */
const credentialBox = (email, password) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="background:${T.ink};border-radius:14px;margin:20px 0;overflow:hidden">
    <tr>
      <td style="padding:12px 22px;border-bottom:1px solid #1e293b">
        <p style="margin:0;font-family:${T.fontBase};font-size:11px;font-weight:700;
                   letter-spacing:0.1em;text-transform:uppercase;color:#94a3b8">Your login details</p>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 22px 8px">
        <p style="margin:0 0 4px;font-family:${T.fontBase};font-size:11px;letter-spacing:0.08em;
                   text-transform:uppercase;color:#94a3b8">Email</p>
        <p style="margin:0 0 18px;font-family:${T.fontMono};font-size:15px;color:#ffffff">${email}</p>
        <p style="margin:0 0 4px;font-family:${T.fontBase};font-size:11px;letter-spacing:0.08em;
                   text-transform:uppercase;color:#94a3b8">Temporary password</p>
        <p style="margin:0 0 16px;font-family:${T.fontMono};font-size:20px;font-weight:700;
                   color:${T.gold};letter-spacing:0.08em">${password}</p>
      </td>
    </tr>
  </table>`;

/** Divider */
const divider = () =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0">
    <tr><td style="height:1px;background:${T.border};line-height:1px;font-size:0">&nbsp;</td></tr>
  </table>`;

/** Button (shown only when APP_URL is set in Railway) */
const button = (label = 'Open Swara SHG') => process.env.APP_URL
  ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 4px"><tr>
       <td style="background:${T.brand};border-radius:10px">
         <a href="${process.env.APP_URL}" style="display:inline-block;padding:13px 26px;font-family:${T.fontBase};
            font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">${label}</a>
       </td></tr></table>`
  : '';

/** Closing note + optional button */
const cta = (text) => `
  ${divider()}
  <p style="margin:0 0 14px;font-family:${T.fontBase};font-size:13px;color:${T.inkMid};line-height:1.6">${text}</p>
  ${button()}`;

/** Success banner */
const successBanner = (text) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    style="background:${T.greenBg};border:1px solid ${T.greenBorder};border-radius:12px;margin:20px 0">
    <tr>
      <td style="padding:16px 20px;text-align:center;font-family:${T.fontBase};
                 font-size:15px;font-weight:700;color:${T.green}">${text}</td>
    </tr>
  </table>`;


// ═══════════════════════════════════════════════════════════════
//  MEMBER WELCOME
// ═══════════════════════════════════════════════════════════════
const memberWelcome = (member, credentials) => ({
  subject: `Welcome to Swara SHG — Your Login Details`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Welcome to <strong style="color:${T.ink}">Swara Self Help Group</strong>. Your member account has been created and you are now part of our community.`)}
    ${para(`Use the credentials below to access your member dashboard.`)}
    ${credentialBox(credentials.email, credentials.password)}
    ${alert(
      'Change Your Password on First Login',
      'You will be prompted to set a new password the first time you sign in. Please choose a strong, unique password.',
      { color: T.amber, bg: T.amberBg, border: T.amberBorder, icon: '🔑' }
    )}
    ${para(`Once logged in you can view your savings balance, check loan eligibility, and manage your account from the member dashboard.`)}
    ${cta('If you did not expect this email or believe it was sent in error, please contact the group administrator immediately.')}
  `, { accentColor: T.brandAccent, badgeLabel: 'Welcome' }),
});

// ═══════════════════════════════════════════════════════════════
//  DEPOSIT TEMPLATES
// ═══════════════════════════════════════════════════════════════
const depositSubmitted = (member, deposit) => ({
  subject: `Deposit Received — Awaiting Approval`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Your deposit has been received and is <strong style="color:${T.amber}">awaiting admin approval</strong>. You will be notified once it has been reviewed.`)}
    ${heroStat('Amount Deposited', fmt(deposit.totalAmount), { color: T.amber, bg: T.amberBg, border: T.amberBorder })}
    ${dataTable([
      ['M-PESA Code',  deposit.mpesaCode],
      ['Submitted On', fdt(new Date())],
      ['Status',       'Pending Approval'],
    ], { accentColor: T.amber, bgColor: T.amberBg, borderColor: T.amberBorder })}
    ${cta('You will receive a follow-up email once your deposit has been reviewed by an administrator.')}
  `, { accentColor: T.amber, badgeLabel: 'Deposit Received' }),
});

const depositApproved = (member, deposit) => ({
  subject: `Deposit Approved`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Your deposit has been <strong style="color:${T.green}">approved and distributed</strong> to your account.`)}
    ${heroStat('Total Distributed', fmt(deposit.totalAmount), { color: T.green, bg: T.greenBg, border: T.greenBorder })}
    ${dataTable([
      ['M-PESA Code',   deposit.mpesaCode],
      ['Approved On',   fdt(new Date())],
      ...(Number(deposit.savingsAmount)       > 0 ? [['Savings',         fmt(deposit.savingsAmount)]]       : []),
      ...(Number(deposit.loanPaymentAmount)   > 0 ? [['Loan Payment',    fmt(deposit.loanPaymentAmount)]]   : []),
      ...(Number(deposit.seedCapitalAmount)   > 0 ? [['Seed Capital',    fmt(deposit.seedCapitalAmount)]]   : []),
      ...(Number(deposit.agmFeeAmount)        > 0 ? [['AGM Fee',         fmt(deposit.agmFeeAmount)]]        : []),
      ...(Number(deposit.savingsFineAmount)   > 0 ? [['Savings Fine',    fmt(deposit.savingsFineAmount)]]   : []),
      ...(Number(deposit.chamaaFineAmount)    > 0 ? [['Chamaa Fine',     fmt(deposit.chamaaFineAmount)]]    : []),
      ...(Number(deposit.othersAmount)        > 0 ? [['Others',          fmt(deposit.othersAmount)]]        : []),
    ], { accentColor: T.green, bgColor: T.greenBg, borderColor: T.greenBorder })}
    ${cta('Log in to your account to view your updated balances.')}
  `, { accentColor: T.green, badgeLabel: 'Deposit Approved' }),
});

const depositRejected = (member, deposit) => ({
  subject: `Deposit Rejected`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Unfortunately, your deposit has been <strong style="color:${T.red}">rejected</strong>. Please review the details below.`)}
    ${dataTable([
      ['Amount',      fmt(deposit.totalAmount)],
      ['M-PESA Code', deposit.mpesaCode],
      ['Reason',      deposit.rejectionReason || 'Not specified'],
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${cta('Please contact the administrator or resubmit with a valid M-PESA transaction.')}
  `, { accentColor: T.red, badgeLabel: 'Deposit Rejected' }),
});

// ═══════════════════════════════════════════════════════════════
//  LOAN TEMPLATES
// ═══════════════════════════════════════════════════════════════
const loanApplied = (member, loan) => ({
  subject: `Loan Application Received`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Your loan application has been received and is <strong style="color:${T.blue}">awaiting guarantor approvals and admin review</strong>.`)}
    ${heroStat('Loan Amount Applied For', fmt(loan.amount), { color: T.blue, bg: T.blueBg, border: T.blueBorder })}
    ${dataTable([
      ['Duration',    `${loan.durationMonths} month(s)`],
      ['Interest',    `${loan.interestRate}%`],
      ['Applied On',  fdt(new Date())],
      ['Status',      'Pending Approval'],
    ], { accentColor: T.blue, bgColor: T.blueBg, borderColor: T.blueBorder })}
    ${cta('You will be notified once all guarantors have responded and the loan has been reviewed by an administrator.')}
  `, { accentColor: T.blue, badgeLabel: 'Loan Application' }),
});

const loanApproved = (member, loan) => {
  const txFee     = Number(loan.transactionFee ?? 108);
  const principal = Number(loan.amount);
  const interest  = principal * Number(loan.interestRate) / 100;
  const repayment = loan.totalRepayment || (principal + interest + txFee);
  const disbursed = loan.disbursedAmount || principal;
  return {
    subject: `Loan Approved`,
    html: layout(`
      ${greeting(member.firstName)}
      ${para(`Congratulations! Your loan has been <strong style="color:${T.green}">approved and disbursed</strong>.`)}
      ${splitStat(
        { label: 'You Will Receive', value: fmt(disbursed), sub: 'Principal disbursed to you' },
        { label: 'You Will Repay',   value: fmt(repayment), sub: `Principal + ${loan.interestRate}% interest + fee` }
      )}
      ${dataTable([
        ['Principal',        fmt(principal)],
        ['Interest',         `${loan.interestRate}% = ${fmt(interest)}`],
        ['Transaction Fee',  `${fmt(txFee)} (included in repayment)`],
        ['Total Repayment',  fmt(repayment)],
        ['Duration',         `${loan.durationMonths} month(s)`],
        ['Disbursed On',     fdt(loan.disbursementDate)],
        ['Due Date',         fd(loan.dueDate)],
      ], { accentColor: T.green, bgColor: T.greenBg, borderColor: T.greenBorder })}
      ${cta('Please ensure timely repayment to maintain a good credit record and avoid penalties.')}
    `, { accentColor: T.green, badgeLabel: 'Loan Approved' }),
  };
};

const loanRejected = (member, loan) => ({
  subject: `Loan Application Rejected`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Your loan application of <strong style="color:${T.ink}">${fmt(loan.amount)}</strong> has been <strong style="color:${T.red}">rejected</strong>.`)}
    ${dataTable([
      ['Amount',   fmt(loan.amount)],
      ['Reason',   loan.rejectionReason || 'Not specified'],
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${cta('Please contact the administrator for more information or to discuss your eligibility.')}
  `, { accentColor: T.red, badgeLabel: 'Loan Rejected' }),
});

// ─────────────────────────────────────────────────────────────
//  Top-up rejection — distinct from a regular loan rejection
//  because the member already has an active loan that reverted
//  from 'topped_up' back to 'active'/'arrears' when this top-up
//  was declined. This template clarifies that the original loan
//  is untouched and still needs to be repaid on its own terms.
// ─────────────────────────────────────────────────────────────
const loanTopUpRejected = (member, topUpLoan, originalLoan) => ({
  subject: `Top-Up Request Rejected`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Your request to top up your loan to <strong style="color:${T.ink}">${fmt(topUpLoan.amount)}</strong> has been <strong style="color:${T.red}">rejected</strong>.`)}
    ${dataTable([
      ['Requested Top-Up Amount', fmt(topUpLoan.amount)],
      ['Reason',                  topUpLoan.rejectionReason || 'Not specified'],
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${alert(
      'Your Original Loan Remains Active',
      `Your original loan was not affected by this rejection. It remains ${originalLoan.status === 'arrears' ? 'in <strong>arrears</strong>' : '<strong>active</strong>'} with a remaining balance of ${fmt(originalLoan.remainingBalance)}, due on ${fd(originalLoan.dueDate)}.`,
      { color: T.blue, bg: T.blueBg, border: T.blueBorder, icon: 'ℹ️' }
    )}
    ${cta('Please continue making payments on your original loan as scheduled. Contact the administrator for more information about this decision.')}
  `, { accentColor: T.red, badgeLabel: 'Top-Up Rejected' }),
});

const loanPaymentRecorded = (member, payment, loan) => {
  const fullyPaid = loan.remainingBalance <= 0;
  return {
    subject: `Loan Payment Recorded`,
    html: layout(`
      ${greeting(member.firstName)}
      ${para(`A loan payment has been recorded on your account.`)}
      ${heroStat('Payment Amount', fmt(payment.amount), { color: T.green, bg: T.greenBg, border: T.greenBorder })}
      ${dataTable([
        ['Payment Date',      fdt(payment.paymentDate || new Date())],
        ['Payment Method',    payment.paymentMethod || 'Cash'],
        ['Remaining Balance', fmt(loan.remainingBalance)],
        ...(fullyPaid ? [['Loan Status', '✓ FULLY PAID']] : []),
      ], { accentColor: fullyPaid ? T.green : T.blue, bgColor: fullyPaid ? T.greenBg : T.blueBg, borderColor: fullyPaid ? T.greenBorder : T.blueBorder })}
      ${fullyPaid ? successBanner('🎉 Congratulations — your loan is now fully paid!') : cta('Keep up your payments to maintain a good credit record.')}
    `, { accentColor: fullyPaid ? T.green : T.blue, badgeLabel: 'Payment Recorded' }),
  };
};

const loanArrears = (member, loan) => ({
  subject: `Loan Overdue — Immediate Action Required`,
  html: layout(`
    ${greeting(member.firstName)}
    ${alert(
      'Your Loan Is Overdue',
      'Your loan has entered arrears. Immediate action is required to avoid further penalties.',
      { color: T.red, bg: T.redBg, border: T.redBorder, icon: '🚨' }
    )}
    ${dataTable([
      ['Original Amount',    fmt(loan.amount)],
      ['Remaining Balance',  fmt(loan.remainingBalance)],
      ['Penalty Rate',       '5% per month'],
      ['Due Date',           fd(loan.dueDate)],
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${para(`You have <strong>3 months</strong> to clear the outstanding balance before the loan enters default. In default, your savings may be deducted and your guarantors will be held liable.`)}
    ${cta('Please make payment immediately or contact the administrator to arrange a repayment plan.')}
  `, { accentColor: T.red, badgeLabel: 'Loan Overdue' }),
});

const loanDefault = (member, loan, savingsDeducted) => ({
  subject: `Loan Defaulted — Action Taken`,
  html: layout(`
    ${greeting(member.firstName)}
    ${alert(
      'Loan Default',
      'Your loan has entered default status. Please contact the administrator urgently.',
      { color: T.red, bg: T.redBg, border: T.redBorder, icon: '🚫' }
    )}
    ${dataTable([
      ['Loan Amount',       fmt(loan.amount)],
      ['Remaining Balance', fmt(loan.remainingBalance)],
      ...(savingsDeducted > 0 ? [['Savings Deducted', fmt(savingsDeducted)]] : []),
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${savingsDeducted > 0
      ? para(`Your savings of <strong>${fmt(savingsDeducted)}</strong> have been applied toward your outstanding balance.`)
      : ''
    }
    ${para(`Your guarantors have been notified of their liability for the remaining balance.`)}
    ${cta('Please contact the administrator urgently to resolve this matter.')}
  `, { accentColor: T.red, badgeLabel: 'Loan Default' }),
});

// ═══════════════════════════════════════════════════════════════
//  GUARANTOR TEMPLATES
// ═══════════════════════════════════════════════════════════════
const guarantorRequest = (guarantor, borrower, loan) => ({
  subject: `Guarantor Request from ${borrower.firstName} ${borrower.lastName}`,
  html: layout(`
    ${greeting(guarantor.firstName)}
    ${para(`<strong style="color:${T.ink}">${borrower.firstName} ${borrower.lastName}</strong> has requested you to serve as a <strong>loan guarantor</strong>.`)}
    ${dataTable([
      ['Borrower',        `${borrower.firstName} ${borrower.lastName}`],
      ['Loan Amount',     fmt(loan.amount)],
      ['Duration',        `${loan.durationMonths} month(s) @ ${loan.interestRate}%`],
      ['Total Repayment', fmt(Number(loan.amount) + Number(loan.amount) * Number(loan.interestRate) / 100)],
      ['Requested On',    fdt(new Date())],
    ], { accentColor: T.purple, bgColor: T.purpleBg, borderColor: T.purpleBorder })}
    ${alert(
      'Guarantor Liability',
      'As a guarantor, you are liable for repayment if the borrower defaults on this loan. Please consider carefully before accepting.',
      { color: T.amber, bg: T.amberBg, border: T.amberBorder, icon: '⚠️' }
    )}
    ${para(`Please log in to your account to <strong>accept or decline</strong> this request.`)}
    ${cta('This request will expire if not responded to promptly. Please log in as soon as possible.')}
  `, { accentColor: T.purple, badgeLabel: 'Guarantor Request' }),
});

const guarantorAccepted = (borrower, guarantor) => ({
  subject: `Guarantor Accepted — ${guarantor.firstName} ${guarantor.lastName}`,
  html: layout(`
    ${greeting(borrower.firstName)}
    ${para(`<strong style="color:${T.green}">${guarantor.firstName} ${guarantor.lastName}</strong> has accepted to guarantee your loan.`)}
    ${cta('Once all guarantors have accepted, your loan will proceed to admin review.')}
  `, { accentColor: T.green, badgeLabel: 'Guarantor Accepted' }),
});

const guarantorDeclined = (borrower, guarantor, reason) => ({
  subject: `Guarantor Declined — ${guarantor.firstName} ${guarantor.lastName}`,
  html: layout(`
    ${greeting(borrower.firstName)}
    ${para(`<strong style="color:${T.red}">${guarantor.firstName} ${guarantor.lastName}</strong> has declined to guarantee your loan.`)}
    ${reason ? dataTable([['Reason', reason]], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder }) : ''}
    ${cta('Please log in to select a replacement guarantor to continue your loan application.')}
  `, { accentColor: T.red, badgeLabel: 'Guarantor Declined' }),
});

const guarantorLiability = (guarantor, borrower, loanId, amount) => ({
  subject: `Guarantor Liability Notice`,
  html: layout(`
    ${greeting(guarantor.firstName)}
    ${alert(
      'Guaranteed Loan Has Defaulted',
      `A loan you guaranteed for ${borrower.firstName} ${borrower.lastName} (Loan #${loanId}) has defaulted.`,
      { color: T.red, bg: T.redBg, border: T.redBorder, icon: '🚨' }
    )}
    ${heroStat('Your Liability', fmt(amount), { color: T.red, bg: T.redBg, border: T.redBorder })}
    ${cta('Please contact the administrator immediately to arrange payment of your guarantor liability.')}
  `, { accentColor: T.red, badgeLabel: 'Liability Notice' }),
});

const guarantorLoanApproved = (guarantor, borrower, loan) => {
  const txFee     = Number(loan.transactionFee ?? 108);
  const principal = Number(loan.amount);
  const interest  = principal * Number(loan.interestRate) / 100;
  const repayment = loan.totalRepayment || (principal + interest + txFee);
  return {
    subject: `Loan Approved — ${borrower.firstName} ${borrower.lastName}'s Loan`,
    html: layout(`
      ${greeting(guarantor.firstName)}
      ${para(`The loan you agreed to guarantee for <strong style="color:${T.ink}">${borrower.firstName} ${borrower.lastName}</strong> has been <strong style="color:${T.green}">approved and disbursed</strong>.`)}
      ${dataTable([
        ['Borrower',         `${borrower.firstName} ${borrower.lastName}`],
        ['Amount Disbursed', fmt(loan.disbursedAmount || principal)],
        ['Total Repayment',  fmt(repayment)],
        ['Duration',         `${loan.durationMonths} month(s) @ ${loan.interestRate}%`],
        ['Disbursed On',     fdt(loan.disbursementDate)],
        ['Due Date',         fd(loan.dueDate)],
      ], { accentColor: T.green, bgColor: T.greenBg, borderColor: T.greenBorder })}
      ${alert(
        'Your Liability Remains Active',
        'As a guarantor, you remain liable if the borrower fails to repay. You will be notified if the loan enters arrears or default.',
        { color: T.amber, bg: T.amberBg, border: T.amberBorder, icon: 'ℹ️' }
      )}
      ${cta('No action is required from you at this time.')}
    `, { accentColor: T.green, badgeLabel: 'Loan Approved' }),
  };
};

// ═══════════════════════════════════════════════════════════════
//  ADMIN NOTIFICATION TEMPLATES
// ═══════════════════════════════════════════════════════════════
const adminDepositPending = (member, deposit) => ({
  subject: `New Deposit Pending — ${member.firstName} ${member.lastName}`,
  html: layout(`
    ${para(`A new deposit from <strong style="color:${T.ink}">${member.firstName} ${member.lastName}</strong> requires your approval.`)}
    ${heroStat('Deposit Amount', fmt(deposit.totalAmount), { color: T.blue, bg: T.blueBg, border: T.blueBorder })}
    ${dataTable([
      ['Member',      `${member.firstName} ${member.lastName}`],
      ['M-PESA Code', deposit.mpesaCode],
      ['Submitted',   fdt(new Date())],
      ...(deposit.mpesaMessage ? [['M-PESA Message', deposit.mpesaMessage]] : []),
    ], { accentColor: T.blue, bgColor: T.blueBg, borderColor: T.blueBorder })}
    ${cta('Please log in to the admin dashboard to review and approve this deposit.')}
  `, { accentColor: T.blue, badgeLabel: 'Deposit Pending' }),
});

const adminLoanPending = (member, loan) => ({
  subject: `New Loan Application — ${member.firstName} ${member.lastName}`,
  html: layout(`
    ${para(`A new loan application from <strong style="color:${T.ink}">${member.firstName} ${member.lastName}</strong> requires your attention.`)}
    ${heroStat('Loan Amount', fmt(loan.amount), { color: T.purple, bg: T.purpleBg, border: T.purpleBorder })}
    ${dataTable([
      ['Member',     `${member.firstName} ${member.lastName}`],
      ['Duration',   `${loan.durationMonths} month(s) @ ${loan.interestRate}%`],
      ['Applied On', fdt(new Date())],
    ], { accentColor: T.purple, bgColor: T.purpleBg, borderColor: T.purpleBorder })}
    ${cta('Please log in to the admin dashboard to review and process this loan application.')}
  `, { accentColor: T.purple, badgeLabel: 'Loan Application' }),
});

const adminGuarantorRequestOffice = (member, loan) => ({
  subject: `Office Guarantor Request — ${member.firstName} ${member.lastName}`,
  html: layout(`
    ${para(`<strong style="color:${T.ink}">${member.firstName} ${member.lastName}</strong> has requested <strong>The Office</strong> to serve as a loan guarantor.`)}
    ${dataTable([
      ['Member',       `${member.firstName} ${member.lastName}`],
      ['Amount',       fmt(loan.amount)],
      ['Duration',     `${loan.durationMonths} month(s)`],
      ['Requested On', fdt(new Date())],
    ], { accentColor: T.amber, bgColor: T.amberBg, borderColor: T.amberBorder })}
    ${cta('Please log in to the admin dashboard to approve or decline this office guarantor request.')}
  `, { accentColor: T.amber, badgeLabel: 'Office Guarantor Request' }),
});

// ═══════════════════════════════════════════════════════════════
//  SAVINGS DEDUCTION TEMPLATES
// ═══════════════════════════════════════════════════════════════
const DIVIDEND_NOTE = 'Please note: You forfeit all the dividend portion the savings earned by offsetting your loan using the savings.';

// Automatic deduction when a loan is in default: seed capital -> AGM fee -> loan
const savingsDeducted = (member, d) => ({
  subject: `Savings Deducted for Defaulted Loan`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`Because your loan${d.loanId ? ` (#${d.loanId})` : ''} is in <strong style="color:${T.red}">default</strong>, amounts have been deducted from your savings.`)}
    ${heroStat('Total Deducted', fmt((d.seed || 0) + (d.agm || 0) + (d.loan || 0)), { color: T.red, bg: T.redBg, border: T.redBorder })}
    ${dataTable([
      ...(d.seed > 0 ? [['Seed Capital', fmt(d.seed)]] : []),
      ...(d.agm  > 0 ? [['AGM Fee',      fmt(d.agm)]]  : []),
      ...(d.loan > 0 ? [['Loan Repayment', fmt(d.loan)]] : []),
      ['Loan Balance Now', fmt(d.remainingBalance)],
      ['Date', fdt(new Date())],
    ], { accentColor: T.red, bgColor: T.redBg, borderColor: T.redBorder })}
    ${d.loan > 0 ? alert('Dividend Forfeited', DIVIDEND_NOTE, { color: T.amber, bg: T.amberBg, border: T.amberBorder, icon: 'ℹ️' }) : ''}
    ${d.remainingBalance > 0
      ? para(`Savings held back for guarantees you have given will be applied once they are released. The outstanding balance is still due.`)
      : successBanner('Your loan is now fully paid.')}
    ${cta('Log in to your account to see your updated savings and loan balance.')}
  `, { accentColor: T.red, badgeLabel: 'Savings Deducted' }),
});

// Member chose to pay (part of) the loan from savings
const loanPaidFromSavings = (member, d) => ({
  subject: d.fullyPaid ? `Loan Fully Paid From Savings` : `Loan Payment From Savings`,
  html: layout(`
    ${greeting(member.firstName)}
    ${para(`You paid part of your loan from your savings.`)}
    ${heroStat('Paid From Savings', fmt(d.amount), { color: T.green, bg: T.greenBg, border: T.greenBorder })}
    ${dataTable([
      ...(d.loanId ? [['Loan', `#${d.loanId}`]] : []),
      ['Remaining Balance', fmt(d.remainingBalance)],
      ...(d.fullyPaid ? [['Loan Status', '✓ FULLY PAID']] : []),
      ['Date', fdt(new Date())],
    ], { accentColor: T.green, bgColor: T.greenBg, borderColor: T.greenBorder })}
    ${alert('Dividend Forfeited', DIVIDEND_NOTE, { color: T.amber, bg: T.amberBg, border: T.amberBorder, icon: 'ℹ️' })}
    ${d.fullyPaid ? successBanner('🎉 Congratulations — your loan is now fully paid!') : cta('Keep up your payments to maintain a good credit record.')}
  `, { accentColor: T.green, badgeLabel: 'Paid From Savings' }),
});

module.exports = {
  savingsDeducted,
  loanPaidFromSavings,
  memberWelcome,
  depositSubmitted,
  depositApproved,
  depositRejected,
  loanApplied,
  loanApproved,
  loanRejected,
  loanTopUpRejected,
  loanPaymentRecorded,
  loanArrears,
  loanDefault,
  guarantorRequest,
  guarantorAccepted,
  guarantorDeclined,
  guarantorLiability,
  guarantorLoanApproved,
  adminDepositPending,
  adminLoanPending,
  adminGuarantorRequestOffice,
};