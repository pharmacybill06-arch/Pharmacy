const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { requireAuth, protectRouter } = require('../middleware/auth');

// Public: OTP login
router.post('/send-otp', authController.sendOtp);
router.post('/verify-otp', authController.verifyOtp);
router.post('/resend-otp', authController.resendOtp);

// Everything below needs a valid token; the user always comes from the token.
router.use(requireAuth);
protectRouter(router);

router.get('/me', authController.getProfile);
router.put('/me', authController.updateProfile);
router.post('/logout-all', authController.logoutAll);

// Old URL shape kept for existing app builds; :userId must be the caller's own.
router.get('/profile/:userId', authController.getProfile);
router.put('/profile/:userId', authController.updateProfile);

module.exports = router;
