// ReclaimRight Backend
// Node.js + Express backend for APP scam claim calculator and application form

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
  origin: [
    'https://bisque-toad-822057.hostingersite.com',
    'http://localhost:3000',
    'http://localhost:5000'
  ],
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir);
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    cb(null, `${Date.now()}-${uuidv4()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ];

    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Only PDF, image, Word and Excel files are allowed.'));
    }

    cb(null, true);
  }
});

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

function calculateFee(amount, type = '') {
  const claimAmount = Number(amount || 0);
  const lowerType = String(type).toLowerCase();

  if (lowerType.includes('crypto') || lowerType.includes('ftx')) return 699;
  if (claimAmount <= 5000) return 149;
  if (claimAmount <= 25000) return 399;
  return 699;
}

function saveJson(filename, data) {
  const filePath = path.join(dataDir, filename);
  const existing = fs.existsSync(filePath)
    ? JSON.parse(fs.readFileSync(filePath, 'utf8'))
    : [];

  existing.push(data);
  fs.writeFileSync(filePath, JSON.stringify(existing, null, 2));
}

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    service: 'ReclaimRight Backend',
    version: '1.0.0'
  });
});

app.post('/api/calculate-claim', (req, res) => {
  const { name, email, phone, amountLost, scamType, paymentDate } = req.body;
  const amount = Number(amountLost || 0);

  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'Amount lost is required.' });
  }

  const fee = calculateFee(amount, scamType);
  const estimatedNet = Math.max(amount - fee, 0);

  const lead = {
    id: uuidv4(),
    name: name || '',
    email: email || '',
    phone: phone || '',
    amountLost: amount,
    scamType: scamType || '',
    paymentDate: paymentDate || '',
    supportFee: fee,
    estimatedNet,
    createdAt: new Date().toISOString()
  };

  saveJson('leads.json', lead);

  res.json({
    success: true,
    leadId: lead.id,
    reclaimAmount: amount,
    supportFee: fee,
    estimatedNet,
    applicationUrl: `https://bisque-toad-822057.hostingersite.com/application.html?leadId=${lead.id}&amount=${amount}&fee=${fee}&net=${estimatedNet}&type=${encodeURIComponent(scamType || '')}`
  });
});

app.post('/api/application', upload.array('documents', 10), async (req, res) => {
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
      paymentMethod: req.body.paymentMethod || '',
      paymentLocation: req.body.paymentLocation || '',
      foreignCountry: req.body.foreignCountry || '',
      companyPaid: req.body.companyPaid || '',
      howContacted: req.body.howContacted || '',
      whatPromised: req.body.whatPromised || '',
      bankWarning: req.body.bankWarning || '',
      reportedToBank: req.body.reportedToBank || '',
      policeOrActionFraudRef: req.body.policeOrActionFraudRef || '',
      caseDetails: req.body.caseDetails || '',
      consent: req.body.consent === 'true' || req.body.consent === 'on',
      files,
      createdAt: new Date().toISOString()
    };

    saveJson('applications.json', application);

    if (process.env.NOTIFY_EMAIL && process.env.SMTP_USER) {
      await transporter.sendMail({
        from: `ReclaimRight <${process.env.SMTP_USER}>`,
        to: process.env.NOTIFY_EMAIL,
        subject: `New Claim Application - ${application.fullName || 'Unknown Client'}`,
        html: `
          <h2>New Claim Application</h2>
          <p><strong>Name:</strong> ${application.fullName}</p>
          <p><strong>Email:</strong> ${application.email}</p>
          <p><strong>Phone:</strong> ${application.phone}</p>
          <p><strong>Bank / Platform:</strong> ${application.bankName}</p>
          <p><strong>Amount Lost:</strong> £${application.amountLost}</p>
          <p><strong>Scam Type:</strong> ${application.scamType}</p>
          <p><strong>Payment Method:</strong> ${application.paymentMethod}</p>
          <p><strong>Company Paid:</strong> ${application.companyPaid}</p>
          <p><strong>Bank Warning:</strong> ${application.bankWarning}</p>
          <p><strong>Reported To Bank:</strong> ${application.reportedToBank}</p>
          <p><strong>Action Fraud / Police Ref:</strong> ${application.policeOrActionFraudRef}</p>
          <p><strong>Details:</strong></p>
          <p>${application.caseDetails}</p>
          <p><strong>Documents Uploaded:</strong> ${files.length}</p>
        `,
        attachments: files.map(file => ({
          filename: file.originalName,
          path: file.path
        }))
      });
    }

    res.json({
      success: true,
      applicationId: application.id,
      message: 'Application received successfully.'
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Application could not be submitted.' });
  }
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: error.message });
  }

  if (error) {
    return res.status(400).json({ error: error.message });
  }

  next();
});

app.listen(PORT, () => {
  console.log(`ReclaimRight backend running on port ${PORT}`);
});

/*
INSTALLATION

1. Create folder:
   mkdir reclaimright-backend
   cd reclaimright-backend

2. Create files:
   server.js
   package.json
   .env

3. Install:
   npm install

4. Run locally:
   npm run dev

5. Deploy to Render:
   - New Web Service
   - Build command: npm install
   - Start command: npm start
   - Add environment variables from .env
*/
