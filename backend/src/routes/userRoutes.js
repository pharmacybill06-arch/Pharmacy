const express = require('express');
const router = express.Router();
const { protectRouter } = require('../middleware/auth');
protectRouter(router);
const userController = require('../controllers/userController');

// Users are created only by OTP login (/api/auth/verify-otp). Listing every user is gone.


// Get user by ID
router.get('/:userId', userController.getUserById);

// Update user
router.put('/:userId', userController.updateUser);

// Save this device's Expo push token
router.put('/:userId/push-token', userController.savePushToken);

// Delete user
router.delete('/:userId', userController.deleteUser);

module.exports = router;
