import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { firestoreDB } from '../firebaseConfig.js';
import {
  AuthenticatedRequest,
  hashPassword,
  requireAuth,
  sanitizeUser,
  signAuthToken,
  verifyFirebaseIdToken,
  verifyPassword,
} from '../middleware/auth.js';

export const authRouter = Router();

// Helper to generate cryptographically random 4-digit numeric OTP
function generate4DigitOTP(): string {
  return crypto.randomInt(1000, 10000).toString();
}

function sanitizeOtpResponse(otpDoc: any) {
  if (!otpDoc) return undefined;
  const { tempPassword: _tp, tempPasswordHash: _tph, ...safe } = otpDoc;
  return safe;
}

// 1. REGISTER (First-time registration: collects Name, User ID, Email, Password, Phone & sends 4-digit OTP)
authRouter.post('/register', (req: Request, res: Response): void => {
  const { name, userId, email, password, phone } = req.body || {};

  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ success: false, error: 'Full name is required.' });
    return;
  }

  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    res.status(400).json({ success: false, error: 'User ID is required. Please choose a User ID.' });
    return;
  }

  if (!/^[a-zA-Z0-9_-]{3,30}$/.test(cleanUserId)) {
    res.status(400).json({
      success: false,
      error: 'User ID must be 3-30 characters and contain only letters, numbers, underscores, or hyphens.',
    });
    return;
  }

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(cleanEmail)) {
    res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    return;
  }

  if (!password || typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
    return;
  }

  // Check if User ID is already taken by another account
  const existingByUserId = firestoreDB.findUserByUserId(cleanUserId);
  if (existingByUserId) {
    res.status(409).json({
      success: false,
      error: `The User ID "${cleanUserId}" is already taken. Please choose a different User ID.`,
    });
    return;
  }

  // Check if email is already registered
  const existingUser = firestoreDB.findUserByEmail(cleanEmail);
  if (existingUser) {
    res.status(409).json({
      success: false,
      error: `An account with ${cleanEmail} is already registered. Please login with your password.`,
    });
    return;
  }

  const otpCode = generate4DigitOTP();
  const otpDoc = {
    email: cleanEmail,
    code: otpCode,
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 mins
    purpose: 'register',
    tempName: name.trim(),
    tempUserId: cleanUserId,
    tempPasswordHash: hashPassword(password),
    tempPhone: typeof phone === 'string' && phone.trim() ? phone.trim() : undefined,
  };

  firestoreDB.setOTP(cleanEmail, otpDoc);

  res.json({
    success: true,
    message: 'Verification OTP generated. Please enter the 4-digit OTP to activate your account.',
    otpState: sanitizeOtpResponse(otpDoc),
  });
});

// 2. LOGIN (Email + Password or verified Firebase ID Token)
authRouter.post('/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password, firebaseIdToken } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(cleanEmail)) {
    res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    return;
  }

  let verifiedFirebaseUser: { uid: string; email: string; name?: string; picture?: string } | null = null;
  if (typeof firebaseIdToken === 'string' && firebaseIdToken.trim()) {
    verifiedFirebaseUser = await verifyFirebaseIdToken(firebaseIdToken.trim());
    if (verifiedFirebaseUser && verifiedFirebaseUser.email !== cleanEmail) {
      res.status(401).json({ success: false, error: 'Authenticated token does not match email.' });
      return;
    }
  }

  let user = firestoreDB.findUserByEmail(cleanEmail);

  // If authenticated via verified Firebase ID token on a cold backend instance, sync user cleanly
  if (!user && verifiedFirebaseUser) {
    const baseHandle = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '') || 'user';
    const uid = verifiedFirebaseUser.uid;
    user = {
      id: uid,
      userId: baseHandle,
      name: verifiedFirebaseUser.name || baseHandle,
      email: cleanEmail,
      authProvider: 'firebase',
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
    firestoreDB.setUser(uid, user);
  }

  if (!user) {
    res.status(404).json({
      success: false,
      error: `No account found for "${cleanEmail}". Please register first.`,
    });
    return;
  }

  if (!verifiedFirebaseUser) {
    if (!password || typeof password !== 'string') {
      res.status(400).json({ success: false, error: 'Password is required to sign in.' });
      return;
    }

    const storedHash = user.passwordHash || user.password;
    const isPasswordValid = verifyPassword(password, storedHash);
    if (!isPasswordValid) {
      res.status(401).json({
        success: false,
        error: 'Incorrect password entered. Please try again.',
      });
      return;
    }

    // Upgrade legacy plaintext password to scrypt hash if present
    if (user.password && !user.passwordHash) {
      user.passwordHash = hashPassword(password);
      delete user.password;
    }
  }

  user.lastLoginAt = new Date().toISOString();
  if (verifiedFirebaseUser?.uid && user.id !== verifiedFirebaseUser.uid) {
    user.id = verifiedFirebaseUser.uid;
  }
  firestoreDB.setUser(user.id, user);

  const safeUser = sanitizeUser(user)!;
  const token = signAuthToken({
    id: safeUser.id,
    email: safeUser.email,
    userId: safeUser.userId,
  });

  res.json({
    success: true,
    message: 'Login successful.',
    user: safeUser,
    token,
  });
});

// 3. GOOGLE SIGN IN / OAUTH (Requires verified Firebase ID Token)
authRouter.post('/google', async (req: Request, res: Response): Promise<void> => {
  const { idToken } = req.body || {};

  if (!idToken || typeof idToken !== 'string') {
    res.status(401).json({
      success: false,
      error: 'A verified Google Firebase ID token is required.',
    });
    return;
  }

  const verified = await verifyFirebaseIdToken(idToken.trim());
  if (!verified || !verified.email) {
    res.status(401).json({
      success: false,
      error: 'Invalid or expired Google authentication token.',
    });
    return;
  }

  const cleanEmail = verified.email.toLowerCase();
  const cleanName = (verified.name || 'Google User').trim();
  const photoUrl = verified.picture;

  let user = firestoreDB.findUserByEmail(cleanEmail);

  if (!user) {
    const uid = verified.uid || 'uid_g_' + crypto.randomBytes(6).toString('hex');
    const defaultUserId =
      cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') ||
      'user_' + crypto.randomBytes(3).toString('hex');
    user = {
      id: uid,
      userId: defaultUserId,
      name: cleanName,
      email: cleanEmail,
      photoUrl: photoUrl || undefined,
      authProvider: 'google',
      customDisplayName: false,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
    firestoreDB.setUser(uid, user);
  } else {
    user.lastLoginAt = new Date().toISOString();
    if (!user.name && cleanName) {
      user.name = cleanName;
    }
    if (photoUrl && !user.customPhoto) {
      user.photoUrl = photoUrl;
    }
    firestoreDB.setUser(user.id, user);
  }

  const safeUser = sanitizeUser(user)!;
  const token = signAuthToken({
    id: safeUser.id,
    email: safeUser.email,
    userId: safeUser.userId,
  });

  res.json({
    success: true,
    message: 'Signed in with Google successfully.',
    user: safeUser,
    token,
  });
});

// 4. LOGIN VIA OTP (Fallback)
authRouter.post('/login-otp', (req: Request, res: Response): void => {
  const { email } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  const user = firestoreDB.findUserByEmail(cleanEmail);
  if (!user) {
    res.status(404).json({
      success: false,
      error: `No account found for "${cleanEmail}". Please register first.`,
    });
    return;
  }

  const otpCode = generate4DigitOTP();
  const otpDoc = {
    email: cleanEmail,
    code: otpCode,
    expiresAt: Date.now() + 10 * 60 * 1000,
    purpose: 'login',
  };

  firestoreDB.setOTP(cleanEmail, otpDoc);

  res.json({
    success: true,
    message: 'OTP sent to your email for passwordless entry.',
    otpState: sanitizeOtpResponse(otpDoc),
  });
});

// 5. VERIFY OTP (Used on initial registration to confirm email and activate password account)
authRouter.post('/verify-otp', async (req: Request, res: Response): Promise<void> => {
  const { email, code, firebaseIdToken, userId } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanCode = typeof code === 'string' ? code.trim() : '';

  const pending = firestoreDB.getOTP(cleanEmail);
  if (!pending) {
    res.status(400).json({
      success: false,
      error: 'OTP code has expired or is invalid. Please request a new code.',
    });
    return;
  }

  if (pending.code !== cleanCode) {
    res.status(400).json({
      success: false,
      error: 'Incorrect OTP entered. Please check the code and try again.',
    });
    return;
  }

  let verifiedFbUid: string | undefined;
  if (typeof firebaseIdToken === 'string' && firebaseIdToken.trim()) {
    const fb = await verifyFirebaseIdToken(firebaseIdToken.trim());
    if (fb && fb.email === cleanEmail) {
      verifiedFbUid = fb.uid;
    }
  }

  let user: any;

  if (pending.purpose === 'register') {
    const internalUid = verifiedFbUid || 'uid_' + crypto.randomBytes(8).toString('hex');
    const chosenUserId =
      (typeof userId === 'string' && userId.trim()) ||
      pending.tempUserId ||
      cleanEmail.split('@')[0];
    user = {
      id: internalUid,
      userId: chosenUserId,
      name: pending.tempName || 'User',
      email: pending.email,
      phone: pending.tempPhone,
      passwordHash: pending.tempPasswordHash,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
    firestoreDB.setUser(internalUid, user);
  } else {
    user = firestoreDB.findUserByEmail(cleanEmail);
    if (!user) {
      res.status(404).json({ success: false, error: 'User record not found.' });
      return;
    }
    user.lastLoginAt = new Date().toISOString();
    firestoreDB.setUser(user.id, user);
  }

  firestoreDB.deleteOTP(cleanEmail);

  const safeUser = sanitizeUser(user)!;
  const token = signAuthToken({
    id: safeUser.id,
    email: safeUser.email,
    userId: safeUser.userId,
  });

  res.json({
    success: true,
    user: safeUser,
    token,
  });
});

// 6. RESEND OTP
authRouter.post('/resend-otp', (req: Request, res: Response): void => {
  const { email } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  const pending = firestoreDB.getOTP(cleanEmail);
  if (!pending) {
    res.status(400).json({
      success: false,
      error: 'No active verification session. Please restart registration or login.',
    });
    return;
  }

  const newCode = generate4DigitOTP();
  const updated = {
    ...pending,
    code: newCode,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
  firestoreDB.setOTP(cleanEmail, updated);

  res.json({
    success: true,
    otpState: sanitizeOtpResponse(updated),
  });
});

// 7. CHECK USER ID AVAILABILITY
authRouter.get('/check-userid', (req: Request, res: Response): void => {
  const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
  if (!userId) {
    res.status(400).json({ success: false, error: 'userId parameter required.' });
    return;
  }

  const existing = firestoreDB.findUserByUserId(userId);
  res.json({
    success: true,
    available: !existing,
    userId,
  });
});

// 8. GET ME (Requires valid session token)
authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Access denied for another user account.' });
    return;
  }

  const user = firestoreDB.findUserByEmail(authEmail);
  if (!user) {
    res.status(404).json({ success: false, error: 'User not found in Firestore.' });
    return;
  }

  res.json({ success: true, user: sanitizeUser(user) });
});

// 9. UPDATE USER PROFILE (Requires valid session token; never trusts arbitrary email in body)
authRouter.put('/profile', requireAuth, (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const { email, name, phone, photoUrl, userId } = req.body || {};

  if (typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot modify another user profile.' });
    return;
  }

  const user = firestoreDB.findUserByEmail(authEmail);
  if (!user) {
    res.status(404).json({ success: false, error: 'User not found in Firestore.' });
    return;
  }

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ success: false, error: 'Display Name cannot be empty.' });
      return;
    }
    user.name = name.trim();
    user.customDisplayName = true;
  }

  if (userId !== undefined) {
    if (typeof userId !== 'string' || !userId.trim()) {
      res.status(400).json({ success: false, error: 'User ID (handle) cannot be empty.' });
      return;
    }
    const cleanUserId = userId.trim();
    if (!/^[a-zA-Z0-9_-]{3,30}$/.test(cleanUserId)) {
      res.status(400).json({
        success: false,
        error: 'User ID must be 3-30 characters long and contain only letters, numbers, underscores, or hyphens.',
      });
      return;
    }
    if (!user.userId || user.userId.toLowerCase() !== cleanUserId.toLowerCase()) {
      const existing = firestoreDB.findUserByUserId(cleanUserId);
      if (existing && existing.id !== user.id && existing.email?.toLowerCase() !== authEmail) {
        res.status(400).json({
          success: false,
          error: `The User ID "@${cleanUserId}" is already taken. Please choose another.`,
        });
        return;
      }
      user.userId = cleanUserId;
    }
  }

  if (phone !== undefined) {
    user.phone = typeof phone === 'string' && phone.trim() ? phone.trim() : undefined;
  }

  if (photoUrl !== undefined) {
    const cleanPhoto = typeof photoUrl === 'string' ? photoUrl.trim() : '';
    if (cleanPhoto && !cleanPhoto.startsWith('https://') && !cleanPhoto.startsWith('data:image/')) {
      res.status(400).json({ success: false, error: 'Invalid profile photo URL.' });
      return;
    }
    user.photoUrl = cleanPhoto || undefined;
    if (cleanPhoto) {
      user.customPhoto = true;
    }
  }

  user.lastLoginAt = new Date().toISOString();
  firestoreDB.setUser(user.id, user);

  res.json({
    success: true,
    message: 'Profile updated successfully.',
    user: sanitizeUser(user),
  });
});
