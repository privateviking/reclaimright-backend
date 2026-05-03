const express = require('express');
const cors = require('cors');
const multer = require('multer');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 10000;

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir);
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    cb(null, `${Date.now()}-${uuidv4()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 15
  }
});

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || '',
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || ''
  }
});

function saveJson(filename, data) {
  const filePath = path.join(dataDir, filename);
  let existing = [];

  if (fs.existsSync(filePath)) {
    try {
      existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      existing = [];
    }
  }

  existing.push(data);
  fs.writeFileSync(filePath, JSON.stringify(existing, null, 2));
}

function daysBetween(date1, date2) {
  if (!date1 || !date2) return null;
  const d1 = new Date(date1);
  const d2 = new Date(date2);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return null;
  return Math.ceil(Math.abs(d2 - d1) / (1000 * 60 * 60 * 24));
}

function isAfterOrEqual(date, compareDate) {
  if (!date) return false;
  const d = new Date(date);
  const c = new Date(compareDate);
  if (isNaN(d.getTime())) return false;
  return d >= c;
}

function money(value) {
  const amount = Number(value || 0);
  return Math.max(amount, 0);
}

function calculateSupportFee(amount, caseType = '') {
  const claimAmount = Number(amount || 0);
  const type = String(caseType).toLowerCase();

  if (type.includes('timeshare')) {
    if (claimAmount <= 10000) return 499;
    if (claimAmount <= 50000) return 899;
    return 1499;
  }

  if (type.includes('crypto') || type.includes('ftx') || type.includes('investment')) {
    if (claimAmount <= 10000) return 499;
    if (claimAmount <= 50000) return 899;
    return 1499;
  }

  if (claimAmount <= 5000) return 149;
  if (claimAmount <= 25000) return 399;
  return 699;
}

function calculateAppClaim(input) {
  const amountLost = money(input.amountLost);
  const paymentDate = input.paymentDate || '';
  const reportDate = input.reportDate || '';
  const paymentMethod = String(input.paymentMethod || '').toLowerCase();
  const scamType = String(input.scamType || '').toLowerCase();
  const vulnerable = input.vulnerable === true || input.vulnerable === 'true' || input.vulnerable === 'yes';
  const ignoredWarnings = input.ignoredWarnings === true || input.ignoredWarnings === 'true' || input.ignoredWarnings === 'yes';
  const reportedToBank = input.reportedToBank === true || input.reportedToBank === 'true' || input.reportedToBank === 'yes';
  const stillSendingAfterWarning = input.stillSendingAfterWarning === true || input.stillSendingAfterWarning === 'true' || input.stillSendingAfterWarning === 'yes';

  const mandatoryStart = '2024-10-07';
  const isMandatoryPeriod = isAfterOrEqual(paymentDate, mandatoryStart);
  const reportingDays = daysBetween(paymentDate, reportDate);
  const within13Months = reportingDays === null ? true : reportingDays <= 396;

  let legalRoute = 'APP scam review';
  let cap = 85000;
  let excess = vulnerable ? 0 : 100;
  let liabilityType = 'Bank / payment provider review required';
  let riskFlags = [];
  let positiveFactors = [];
  let score = 60;

  if (!amountLost || amountLost <= 0) {
    return {
      eligible: false,
      estimatedClaimAmount: 0,
      mandatoryCapApplied: false,
      estimatedMandatoryReimbursement: 0,
      supportFee: 0,
      estimatedNetIfSuccessful: 0,
      confidence: 'Unable to calculate',
      liabilityType,
      legalRoute,
      riskFlags: ['Amount lost missing or invalid.'],
      positiveFactors,
      notes: [
        'Enter the amount lost to calculate an estimated claim value.'
      ]
    };
  }

  if (paymentMethod.includes('bank') || paymentMethod.includes('transfer') || !paymentMethod) {
    legalRoute = 'UK APP bank transfer reimbursement route';
    liabilityType = 'Sending and receiving PSP/bank may share liability where rules apply.';
  }

  if (paymentMethod.includes('card') || paymentMethod.includes('credit') || paymentMethod.includes('debit')) {
    legalRoute = 'Card provider / chargeback / credit card protection review';
    liabilityType = 'Card provider liability depends on card type, merchant, misrepresentation and delivery of goods/services.';
    cap = amountLost;
    excess = 0;
    score -= 10;
    riskFlags.push('Card payments are usually assessed under card protection/chargeback routes, not standard APP bank transfer rules.');
  }

  if (paymentMethod.includes('crypto') || scamType.includes('crypto') || scamType.includes('ftx')) {
    legalRoute = 'Crypto / platform / insolvency / fraud review';
    liabilityType = 'Liability may involve bank, card provider, exchange, platform, insolvency route or legal recovery route.';
    score -= 15;
    riskFlags.push('Crypto and failed platform claims are complex and may fall outside standard APP bank transfer reimbursement rules.');
  }

  if (isMandatoryPeriod) {
    positiveFactors.push('Payment date appears to fall after the UK mandatory APP reimbursement rules started on 7 October 2024.');
  } else {
    score -= 15;
    riskFlags.push('Payment appears to be before 7 October 2024, so the mandatory APP reimbursement scheme may not apply. Older voluntary or complaint routes may still be reviewed.');
  }

  if (within13Months) {
    positiveFactors.push('Reported within the 13-month review window or report date not provided.');
  } else {
    score -= 25;
    riskFlags.push('Reported more than approximately 13 months after payment. This may reduce or block eligibility under APP reimbursement rules.');
  }

  if (reportedToBank) {
    positiveFactors.push('Client states the matter was reported to the bank.');
  } else {
    score -= 10;
    riskFlags.push('Not yet reported to bank. Victim should report immediately and obtain a fraud/complaint reference.');
  }

  if (ignoredWarnings && !vulnerable) {
    score -= 25;
    riskFlags.push('Client may have ignored bank warnings. This can create customer-liability or split-liability issues.');
  }

  if (stillSendingAfterWarning && !vulnerable) {
    score -= 20;
    riskFlags.push('Further payments after strong warning signs may create split liability or rejection risk.');
  }

  if (vulnerable) {
    score += 15;
    positiveFactors.push('Potential vulnerable customer factor. Some exclusions/excess may not apply in the same way.');
  }

  const cappedAmount = Math.min(amountLost, cap);
  const estimatedMandatoryReimbursement = Math.max(cappedAmount - excess, 0);
  const mandatoryCapApplied = amountLost > cap;

  let confidence = 'Medium';
  if (score >= 80) confidence = 'Strong';
  if (score >= 60 && score < 80) confidence = 'Medium';
  if (score >= 40 && score < 60) confidence = 'Needs review';
  if (score < 40) confidence = 'Higher risk';

  const supportFee = calculateSupportFee(amountLost, scamType || legalRoute);
  const estimatedNetIfSuccessful = Math.max(estimatedMandatoryReimbursement - supportFee, 0);

  return {
    eligible: true,
    caseCategory: 'APP / financial scam',
    legalRoute,
    liabilityType,
    paymentDate,
    reportDate,
    amountLost,
    cap,
    excess,
    mandatoryCapApplied,
    estimatedClaimAmount: amountLost,
    estimatedMandatoryReimbursement,
    supportFee,
    estimatedNetIfSuccessful,
    confidence,
    score,
    positiveFactors,
    riskFlags,
    notes: [
      'This is an indicative calculator only and does not guarantee reimbursement.',
      'UK APP mandatory reimbursement normally applies to in-scope payments made on or after 7 October 2024.',
      'The calculator applies a basic £85,000 cap and possible £100 excess for non-vulnerable consumers.',
      'Final outcome depends on evidence, warnings, payment route, bank investigation, vulnerability, reporting timeline and exclusions.'
    ]
  };
}

function calculateTimeshareClaim(input) {
  const amountLost = money(input.amountLost);
  const contractDate = input.contractDate || input.paymentDate || '';
  const country = String(input.country || input.timeshareCountry || '').toLowerCase();
  const contractTermYears = Number(input.contractTermYears || 0);
  const floatingWeeks = input.floatingWeeks === true || input.floatingWeeks === 'true' || input.floatingWeeks === 'yes';
  const pointsBased = input.pointsBased === true || input.pointsBased === 'true' || input.pointsBased === 'yes';
  const depositCoolingOff = input.depositCoolingOff === true || input.depositCoolingOff === 'true' || input.depositCoolingOff === 'yes';
  const missingAccommodation = input.missingAccommodation === true || input.missingAccommodation === 'true' || input.missingAccommodation === 'yes';
  const financeAgreement = input.financeAgreement === true || input.financeAgreement === 'true' || input.financeAgreement === 'yes';
  const paidByCard = input.paidByCard === true || input.paidByCard === 'true' || input.paidByCard === 'yes';

  let score = 45;
  let riskFlags = [];
  let positiveFactors = [];
  let legalRoute = 'European timeshare legal review';
  let liabilityType = 'Resort / seller / finance provider / card provider review required';

  const post1999 = isAfterOrEqual(contractDate, '1999-01-05');

  if (!amountLost || amountLost <= 0) {
    return {
      eligible: false,
      estimatedClaimAmount: 0,
      supportFee: 0,
      estimatedNetIfSuccessful: 0,
      confidence: 'Unable to calculate',
      legalRoute,
      liabilityType,
      riskFlags: ['Amount paid/lost missing or invalid.'],
      positiveFactors,
      notes: ['Enter the amount paid/lost to calculate an indicative timeshare claim value.']
    };
  }

  if (country.includes('spain') || country.includes('gran canaria') || country.includes('canary')) {
    legalRoute = 'Spanish timeshare claim review';
    score += 15;
    positiveFactors.push('Spanish/Canary Islands timeshare cases may have stronger established claim routes where contract defects apply.');
  } else {
    score -= 5;
    riskFlags.push('Non-Spanish European timeshare cases require country-specific legal review.');
  }

  if (post1999) {
    score += 10;
    positiveFactors.push('Contract appears to be after 5 January 1999, which is relevant for many Spanish timeshare claim reviews.');
  } else {
    score -= 15;
    riskFlags.push('Contract appears to pre-date 5 January 1999, which may reduce Spanish timeshare claim strength.');
  }

  if (contractTermYears > 50) {
    score += 15;
    positiveFactors.push('Contract appears to exceed 50 years or may be in perpetuity.');
  }

  if (floatingWeeks) {
    score += 15;
    positiveFactors.push('Floating weeks indicated. This is a common issue in Spanish timeshare claim reviews.');
  }

  if (pointsBased) {
    score += 15;
    positiveFactors.push('Points-based product indicated. This can be a relevant claim factor.');
  }

  if (depositCoolingOff) {
    score += 15;
    positiveFactors.push('Payment/deposit during cooling-off period indicated.');
  }

  if (missingAccommodation) {
    score += 12;
    positiveFactors.push('Missing exact accommodation/week/occupancy details indicated.');
  }

  if (financeAgreement) {
    score += 8;
    positiveFactors.push('Finance agreement indicated. Lender liability or connected credit routes may need review.');
    liabilityType = 'Resort / seller / finance provider review required';
  }

  if (paidByCard) {
    score += 5;
    positiveFactors.push('Card payment indicated. Chargeback or card provider route may be considered depending on facts.');
  }

  if (!floatingWeeks && !pointsBased && !depositCoolingOff && !missingAccommodation && contractTermYears <= 50) {
    score -= 15;
    riskFlags.push('No obvious Spanish timeshare defect selected. Legal review still possible but claim strength may be lower.');
  }

  let estimatedClaimAmount = amountLost;

  if (score >= 80) {
    estimatedClaimAmount = amountLost;
  } else if (score >= 60) {
    estimatedClaimAmount = Math.round(amountLost * 0.75);
  } else if (score >= 40) {
    estimatedClaimAmount = Math.round(amountLost * 0.5);
  } else {
    estimatedClaimAmount = Math.round(amountLost * 0.25);
  }

  let confidence = 'Medium';
  if (score >= 80) confidence = 'Strong';
  if (score >= 60 && score < 80) confidence = 'Medium';
  if (score >= 40 && score < 60) confidence = 'Needs review';
  if (score < 40) confidence = 'Higher risk';

  const supportFee = calculateSupportFee(amountLost, 'timeshare');
  const estimatedNetIfSuccessful = Math.max(estimatedClaimAmount - supportFee, 0);

  return {
    eligible: true,
    caseCategory: 'European timeshare',
    legalRoute,
    liabilityType,
    amountLost,
    estimatedClaimAmount,
    supportFee,
    estimatedNetIfSuccessful,
    confidence,
    score,
    positiveFactors,
    riskFlags,
    notes: [
      'This is an indicative calculator only and does not guarantee success.',
      'Spanish timeshare indicators include contracts after 5 January 1999, terms over 50 years/perpetuity, floating weeks/points, cooling-off deposits and missing occupancy details.',
      'European timeshare claims require country-specific legal review.',
      'Final outcome depends on contract documents, resort/entity, country, finance agreement, limitation periods and court/legal assessment.'
    ]
  };
}

function calculateGeneralFinancialClaim(input) {
  const amountLost = money(input.amountLost);
  const scamType = String(input.scamType || '').toLowerCase();
  const paymentMethod = String(input.paymentMethod || '').toLowerCase();

  let score = 50;
  let riskFlags = [];
  let positiveFactors = [];
  let legalRoute = 'Financial scam review';
  let liabilityType = 'Bank / card provider / platform / legal route review required';

  if (!amountLost || amountLost <= 0) {
    return {
      eligible: false,
      estimatedClaimAmount: 0,
      supportFee: 0,
      estimatedNetIfSuccessful: 0,
      confidence: 'Unable to calculate',
      legalRoute,
      liabilityType,
      riskFlags: ['Amount lost missing or invalid.'],
      positiveFactors,
      notes: ['Enter the amount lost to calculate an indicative claim value.']
    };
  }

  if (scamType.includes('investment') || scamType.includes('ponzi')) {
    score += 5;
    legalRoute = 'Investment fraud / misrepresentation review';
    positiveFactors.push('Investment fraud route selected.');
  }

  if (scamType.includes('invoice')) {
    score += 5;
    legalRoute = 'Invoice fraud / business email compromise review';
    positiveFactors.push('Invoice scam route selected.');
  }

  if (paymentMethod.includes('card')) {
    score += 5;
    positiveFactors.push('Card payment indicated. Chargeback/card provider review may be possible.');
  }

  if (paymentMethod.includes('crypto')) {
    score -= 15;
    riskFlags.push('Direct crypto transfers can be difficult to recover and may need tracing/legal review.');
  }

  if (paymentMethod.includes('bank')) {
    score += 5;
    positiveFactors.push('Bank transfer indicated. APP-style route may need review depending on jurisdiction and dates.');
  }

  let estimatedClaimAmount = amountLost;

  if (score >= 70) {
    estimatedClaimAmount = amountLost;
  } else if (score >= 50) {
    estimatedClaimAmount = Math.round(amountLost * 0.65);
  } else {
    estimatedClaimAmount = Math.round(amountLost * 0.35);
  }

  let confidence = 'Medium';
  if (score >= 75) confidence = 'Strong';
  if (score >= 55 && score < 75) confidence = 'Medium';
  if (score >= 40 && score < 55) confidence = 'Needs review';
  if (score < 40) confidence = 'Higher risk';

  const supportFee = calculateSupportFee(amountLost, scamType);
  const estimatedNetIfSuccessful = Math.max(estimatedClaimAmount - supportFee, 0);

  return {
    eligible: true,
    caseCategory: 'Financial scam',
    legalRoute,
    liabilityType,
    amountLost,
    estimatedClaimAmount,
    supportFee,
    estimatedNetIfSuccessful,
    confidence,
    score,
    positiveFactors,
    riskFlags,
    notes: [
      'This is an indicative calculator only and does not guarantee recovery.',
      'Financial scam recovery depends on payment method, jurisdiction, evidence, platform status, bank/card provider duties and legal routes.',
      'Crypto, fake company and investment fraud cases may require legal review, tracing, insolvency route or regulator/law enforcement reporting.'
    ]
  };
}

function calculateClaim(input) {
  const caseType = String(input.caseType || input.claimType || input.scamType || '').toLowerCase();

  if (
    caseType.includes('timeshare') ||
    caseType.includes('holiday ownership') ||
    caseType.includes('anfi') ||
    caseType.includes('club la costa')
  ) {
    return calculateTimeshareClaim(input);
  }

  if (
    caseType.includes('app') ||
    caseType.includes('authorised push') ||
    caseType.includes('bank transfer') ||
    caseType.includes('romance') ||
    caseType.includes('invoice') ||
    caseType.includes('impersonation') ||
    caseType.includes('purchase')
  ) {
    return calculateAppClaim(input);
  }

  return calculateGeneralFinancialClaim(input);
}

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    service: 'Oakbridge Claims Backend',
    version: '2.0.0',
    calculator: 'APP scams, financial scams and European timeshare claim estimator'
  });
});

app.post('/api/calculate-claim', (req, res) => {
  try {
    const calculation = calculateClaim(req.body);
    const leadId = uuidv4();

    const lead = {
      id: leadId,
      input: req.body,
      calculation,
      createdAt: new Date().toISOString()
    };

    saveJson('leads.json', lead);

    res.json({
      success: true,
      leadId,
      ...calculation,
      reclaimAmount: calculation.estimatedClaimAmount,
      supportFee: calculation.supportFee,
      estimatedNet: calculation.estimatedNetIfSuccessful,
      applicationUrl:
        `https://bisque-toad-822057.hostingersite.com/application.html?leadId=${leadId}` +
        `&amount=${encodeURIComponent(calculation.estimatedClaimAmount || 0)}` +
        `&fee=${encodeURIComponent(calculation.supportFee || 0)}` +
        `&net=${encodeURIComponent(calculation.estimatedNetIfSuccessful || 0)}` +
        `&type=${encodeURIComponent(req.body.scamType || req.body.caseType || '')}` +
        `&confidence=${encodeURIComponent(calculation.confidence || '')}` +
        `&route=${encodeURIComponent(calculation.legalRoute || '')}`
    });
  } catch (error) {
    console.error('Calculator error:', error);
    res.status(500).json({ error: 'Calculator failed.' });
  }
});

app.post('/api/application', upload.array('documents', 15), async (req, res) => {
  try {
    const files = (req.files || []).map(file => ({
      originalName: file.originalname,
      filename: file.filename,
      path: file.path,
      size: file.size,
      mimetype: file.mimetype
    }));

    const application = {
      id: uuidv4(),
      leadId: req.body.leadId || '',
      fullName: req.body.fullName || '',
      email: req.body.email || '',
      phone: req.body.phone || '',
      address: req.body.address || '',
      bankName: req.body.bankName || '',
      amountLost: req.body.amountLost || '',
      scamType: req.body.scamType || '',
      caseType: req.body.caseType || '',
      paymentMethod: req.body.paymentMethod || '',
      paymentDate: req.body.paymentDate || '',
      reportDate: req.body.reportDate || '',
      country: req.body.country || '',
      companyPaid: req.body.companyPaid || '',
      howContacted: req.body.howContacted || '',
      bankWarning: req.body.bankWarning || '',
      reportedToBank: req.body.reportedToBank || '',
      vulnerable: req.body.vulnerable || '',
      policeOrActionFraudRef: req.body.policeOrActionFraudRef || '',
      caseDetails: req.body.caseDetails || '',
      consent: req.body.consent === 'true' || req.body.consent === 'on',
      files,
      createdAt: new Date().toISOString()
    };

    saveJson('applications.json', application);

    try {
      if (process.env.NOTIFY_EMAIL && process.env.SMTP_USER && process.env.SMTP_PASS) {
        await transporter.sendMail({
          from: `Oakbridge Claims <${process.env.SMTP_USER}>`,
          to: process.env.NOTIFY_EMAIL,
          subject: `New Claim Application - ${application.fullName || 'Unknown Client'}`,
          html: `
            <h2>New Claim Application</h2>
            <p><strong>Application ID:</strong> ${application.id}</p>
            <p><strong>Name:</strong> ${application.fullName}</p>
            <p><strong>Email:</strong> ${application.email}</p>
            <p><strong>Phone:</strong> ${application.phone}</p>
            <p><strong>Address:</strong> ${application.address}</p>
            <p><strong>Bank / Platform:</strong> ${application.bankName}</p>
            <p><strong>Amount Lost:</strong> £${application.amountLost}</p>
            <p><strong>Case Type:</strong> ${application.caseType}</p>
            <p><strong>Scam Type:</strong> ${application.scamType}</p>
            <p><strong>Payment Method:</strong> ${application.paymentMethod}</p>
            <p><strong>Payment Date:</strong> ${application.paymentDate}</p>
            <p><strong>Report Date:</strong> ${application.reportDate}</p>
            <p><strong>Country:</strong> ${application.country}</p>
            <p><strong>Company Paid:</strong> ${application.companyPaid}</p>
            <p><strong>How Contacted:</strong> ${application.howContacted}</p>
            <p><strong>Bank Warning:</strong> ${application.bankWarning}</p>
            <p><strong>Reported To Bank:</strong> ${application.reportedToBank}</p>
            <p><strong>Vulnerable Customer:</strong> ${application.vulnerable}</p>
            <p><strong>Action Fraud / Police Ref:</strong> ${application.policeOrActionFraudRef}</p>
            <p><strong>Case Details:</strong></p>
            <p>${application.caseDetails}</p>
            <p><strong>Documents Uploaded:</strong> ${files.length}</p>
          `,
          attachments: files.map(file => ({
            filename: file.originalName,
            path: file.path
          }))
        });
      }
    } catch (emailError) {
      console.log('Email failed, but application was saved:', emailError.message);
    }

    res.json({
      success: true,
      applicationId: application.id,
      message: 'Application received successfully.'
    });
  } catch (error) {
    console.error('Application error:', error);
    res.status(500).json({ error: 'Application could not be submitted.' });
  }
});

app.use((error, req, res, next) => {
  console.error('Upload/general error:', error);

  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: error.message });
  }

  return res.status(400).json({ error: error.message || 'Request failed.' });
});

app.listen(PORT, () => {
  console.log(`Oakbridge Claims backend running on port ${PORT}`);
});
