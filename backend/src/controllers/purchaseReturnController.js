const purchaseReturnService = require('../services/purchaseReturnService');

/**
 * Purchase Return HTTP handlers. Every route carries :userId and every service call is
 * scoped by it (a return/batch/distributor of another user is a 404).
 */

function handle(res, error, fallback) {
  if (error.status) {
    return res.status(error.status).json({
      error: error.message,
      message: error.message,
      code: error.code,
      field: error.field,
      ...(error.available !== undefined && { available: error.available, batchId: error.batchId }),
      ...(error.creditNoteId && { creditNoteId: error.creditNoteId }),
    });
  }
  console.error(fallback, error.message);
  return res.status(500).json({ error: fallback });
}

exports.getReasons = (req, res) => {
  res.json({ reasons: purchaseReturnService.REASONS, statuses: purchaseReturnService.STATUSES });
};

exports.list = async (req, res) => {
  try {
    const { userId } = req.params;
    const { distributorId, status, search, limit, offset } = req.query;
    res.json(await purchaseReturnService.listReturns(userId, { distributorId, status, search, limit, offset }));
  } catch (error) {
    handle(res, error, 'Failed to fetch purchase returns');
  }
};

exports.returnableBatches = async (req, res) => {
  try {
    const { userId } = req.params;
    const { distributorId, productId, q } = req.query;
    res.json({ batches: await purchaseReturnService.getReturnableBatches(userId, { distributorId, productId, q }) });
  } catch (error) {
    handle(res, error, 'Failed to fetch batches');
  }
};

// The slip that goes to the distributor with the goods
exports.pdf = async (req, res) => {
  try {
    const { userId, returnId } = req.params;
    const { buffer, fileName } = await purchaseReturnService.buildReturnPdf(userId, returnId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Export-File-Name', fileName);
    res.setHeader('Access-Control-Expose-Headers', 'X-Export-File-Name, Content-Disposition');
    res.send(buffer);
  } catch (error) {
    handle(res, error, 'PDF nahi ban payi');
  }
};

exports.get = async (req, res) => {
  try {
    const { userId, returnId } = req.params;
    res.json({ purchaseReturn: await purchaseReturnService.getReturn(userId, returnId) });
  } catch (error) {
    handle(res, error, 'Failed to fetch purchase return');
  }
};

exports.create = async (req, res) => {
  try {
    const { userId } = req.params;
    const purchaseReturn = await purchaseReturnService.createReturn(userId, req.body || {});
    res.status(201).json({ message: 'Return saved, stock kam ho gaya', purchaseReturn });
  } catch (error) {
    handle(res, error, 'Failed to save purchase return');
  }
};

exports.markCredited = async (req, res) => {
  try {
    const { userId, returnId } = req.params;
    const purchaseReturn = await purchaseReturnService.markCredited(userId, returnId, req.body || {});
    res.json({ message: 'Credited. Ledger me credit line ban gayi.', purchaseReturn });
  } catch (error) {
    handle(res, error, 'Failed to mark return as credited');
  }
};

// One credit note for one or more PENDING returns of the same distributor
exports.createCreditNote = async (req, res) => {
  try {
    const { userId } = req.params;
    const creditNote = await purchaseReturnService.createCreditNote(userId, req.body || {});
    res.status(201).json({ message: 'Credited. Ledger me credit line ban gayi.', creditNote });
  } catch (error) {
    handle(res, error, 'Failed to save credit note');
  }
};

exports.getCreditNote = async (req, res) => {
  try {
    const { userId, creditNoteId } = req.params;
    res.json({ creditNote: await purchaseReturnService.getCreditNote(userId, creditNoteId) });
  } catch (error) {
    handle(res, error, 'Failed to fetch credit note');
  }
};

exports.deleteCreditNote = async (req, res) => {
  try {
    const { userId, creditNoteId } = req.params;
    res.json(await purchaseReturnService.deleteCreditNote(userId, creditNoteId));
  } catch (error) {
    handle(res, error, 'Failed to delete credit note');
  }
};

exports.markRejected = async (req, res) => {
  try {
    const { userId, returnId } = req.params;
    const purchaseReturn = await purchaseReturnService.markRejected(userId, returnId, req.body || {});
    res.json({ message: 'Return rejected', purchaseReturn });
  } catch (error) {
    handle(res, error, 'Failed to reject return');
  }
};

exports.remove = async (req, res) => {
  try {
    const { userId, returnId } = req.params;
    res.json(await purchaseReturnService.deleteReturn(userId, returnId));
  } catch (error) {
    handle(res, error, 'Failed to delete return');
  }
};
