const service = require('../services/nonGstBillService');
const ledgerService = require('../services/ledgerService');

function send(res, error, fallback) {
  if (error && error.status) {
    return res.status(error.status).json({
      error: error.message,
      message: error.message,
      code: error.code,
      field: error.field,
      errors: error.errors || [],
      warnings: error.warnings || [],
    });
  }
  console.error(`[NON_GST_BILL] ${fallback}:`, error?.message);
  return res.status(500).json({ error: fallback });
}

// "₹X advance pada hai…" is only ever a question for the app, never applied here.
async function promptFor(billId) {
  try {
    return await ledgerService.buildOnAccountPrompt(billId);
  } catch (err) {
    return null;
  }
}

exports.reasons = (req, res) => {
  res.json({ reasons: Object.entries(service.REASONS).map(([code, label]) => ({ code, label })) });
};

exports.create = async (req, res) => {
  try {
    const bill = await service.createNonGstBill(req.params.userId, req.body || {});
    res.status(201).json({ bill, onAccountPrompt: await promptFor(bill.id) });
  } catch (error) {
    send(res, error, 'Bina GST bill save nahi hua');
  }
};

exports.update = async (req, res) => {
  try {
    const result = await service.updateNonGstBill(req.userId, req.params.billId, req.body || {});
    res.json({ ...result, onAccountPrompt: await promptFor(req.params.billId) });
  } catch (error) {
    send(res, error, 'Bina GST bill update nahi hua');
  }
};

exports.archive = async (req, res) => {
  try {
    res.json(await service.archiveNonGstBill(req.userId, req.params.billId, req.body || {}));
  } catch (error) {
    send(res, error, 'Archive nahi hua');
  }
};

exports.unarchive = async (req, res) => {
  try {
    const result = await service.unarchiveNonGstBill(req.userId, req.params.billId);
    res.json({ ...result, onAccountPrompt: await promptFor(req.params.billId) });
  } catch (error) {
    send(res, error, 'Wapas nahi aaya');
  }
};

exports.photo = async (req, res) => {
  try {
    const bill = await service.saveNonGstPhoto(req.params.userId, req.params.billId, req.file);
    res.json({ bill });
  } catch (error) {
    send(res, error, 'Photo save nahi hui');
  }
};
