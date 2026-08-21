import User from '../models/User.js';
import { nextEmployeeId } from '../utils/employeeId.js';
import { env } from './env.js';

function clean(value = '') {
  return String(value).trim();
}

export async function bootstrapConfiguredAdmin() {
  const existingAdmin = await User.findOne({ role: 'Admin' }).select('+passwordHash');

  // ADMIN_* is bootstrap-only. Once any Admin exists, env credentials
  // never overwrite/admin-promote accounts on later starts.
  if (existingAdmin) {
    console.log(`[admin] bootstrap already complete: ${existingAdmin.email}`);
    return existingAdmin;
  }

  const name=clean(env.ADMIN_NAME);
  const email=clean(env.ADMIN_EMAIL).toLowerCase();
  const password=clean(env.ADMIN_PASSWORD);

  if (!name || !email || !password) {
    throw new Error(
      'No Admin exists. ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD are required for first startup.'
    );
  }

  if (!email.includes('@')) throw new Error('ADMIN_EMAIL must be a valid email address.');
  if(password.length<12)throw new Error('ADMIN_PASSWORD must be at least 12 characters long for first startup.');

  const existingEmail = await User.findOne({ email }).select('+passwordHash');

  if (existingEmail) {
    existingEmail.name = name;
    existingEmail.passwordHash = await User.hashPassword(password);
    existingEmail.role = 'Admin';
    existingEmail.active = true;
    if (!existingEmail.employeeId) existingEmail.employeeId = await nextEmployeeId();
    await existingEmail.save();
    console.log(`[admin] bootstrap account promoted to Admin: ${email}`);
    return existingEmail;
  }

  const admin = await User.create({
    name,
    email,
    passwordHash: await User.hashPassword(password),
    role: 'Admin',
    active: true,
    title: 'Administrator',
    employeeId: await nextEmployeeId()
  });

  console.log(`[admin] first bootstrap Admin created: ${email}`);
  return admin;
}
