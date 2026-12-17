const prisma = require('../models/prisma');
const { clearUserCache } = require('../middleware/auth');

// Create a new user
exports.createUser = async (req, res) => {
  try {
    const { email, name, phone } = req.body;

    // Validation
    if (!email || !name) {
      return res.status(400).json({ error: 'Email and name are required' });
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email }
    });

    if (existingUser) {
      return res.status(409).json({ error: 'User with this email already exists' });
    }

    // Create new user
    const newUser = await prisma.user.create({
      data: {
        email,
        name,
        phone: phone || null
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        createdAt: true
      }
    });

    res.status(201).json({
      message: 'User created successfully',
      user: newUser
    });
  } catch (error) {
    console.error('Error creating user:', error.message);
    res.status(500).json({ error: 'Failed to create user' });
  }
};

// Get user by ID
exports.getUserById = async (req, res) => {
  try {
    const { userId } = req.params;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        bills: {
          select: {
            id: true,
            billNumber: true,
            billDate: true,
            status: true,
            createdAt: true
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      message: 'User fetched successfully',
      user
    });
  } catch (error) {
    console.error('Error fetching user:', error.message);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
};

// Get all users (admin only - for testing)
exports.getAllUsers = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        createdAt: true,
        _count: {
          select: { bills: true }
        }
      }
    });

    res.json({
      message: 'Users fetched successfully',
      total: users.length,
      users
    });
  } catch (error) {
    console.error('Error fetching users:', error.message);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
};

// Update user
exports.updateUser = async (req, res) => {
  try {
    const { userId } = req.params;
    // Phone is the login identity: it can only change through a verified OTP flow.
    const { name } = req.body;

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Update user
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name && { name })
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        updatedAt: true
      }
    });

    res.json({
      message: 'User updated successfully',
      user: updatedUser
    });
  } catch (error) {
    console.error('Error updating user:', error.message);
    res.status(500).json({ error: 'Failed to update user' });
  }
};

// Save/update this device's Expo push token, used for refill-reminder alerts
exports.savePushToken = async (req, res) => {
  try {
    const { userId } = req.params;
    const { expoPushToken } = req.body;

    if (!expoPushToken || typeof expoPushToken !== 'string') {
      return res.status(400).json({ error: 'expoPushToken is required' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    await prisma.user.update({
      where: { id: userId },
      data: { expoPushToken },
    });

    res.json({ message: 'Push token saved' });
  } catch (error) {
    console.error('Error saving push token:', error.message);
    res.status(500).json({ error: 'Failed to save push token' });
  }
};

// DELETE /api/users/:userId — archives the shop, never deletes it. Every bill, payment
// and product stays in the database. The shop is signed out of every device, push alerts
// stop, and login is refused until someone un-archives it in the database.
exports.deleteUser = async (req, res) => {
  try {
    const { userId } = req.params;

    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        isArchived: true,
        archivedAt: new Date(),
        tokenVersion: { increment: 1 },
        expoPushToken: null,
      },
    });
    clearUserCache(userId);

    res.json({
      message: 'Account archived successfully',
      archived: true,
    });
  } catch (error) {
    console.error('Error archiving user:', error.message);
    res.status(500).json({ error: 'Failed to delete user' });
  }
};
