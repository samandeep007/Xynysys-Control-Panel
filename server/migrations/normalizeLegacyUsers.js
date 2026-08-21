import mongoose from 'mongoose';

/**
 * Normalize legacy User documents before Mongoose tries to hydrate them.
 *
 * Older builds stored `location` as GeoJSON:
 *   { type: 'Point', coordinates: [0, 0] }
 *
 * The enterprise portal now stores a human-readable workplace string:
 *   "Hamilton, Ontario"
 *
 * We use the native MongoDB collection here so invalid legacy values can be
 * fixed before any User.find()/save() operation runs.
 */
export async function normalizeLegacyUsers() {
  const db = mongoose.connection.db;
  if (!db) return;

  const users = db.collection('users');

  try {
    const result = await users.updateMany(
      { location: { $type: 'object' } },
      { $set: { location: '' } }
    );

    if (result.modifiedCount > 0) {
      console.log(
        `[database] normalized ${result.modifiedCount} legacy user location value(s)`
      );
    }

    // Defensive cleanup for any array-based legacy location values.
    const arrayResult = await users.updateMany(
      { location: { $type: 'array' } },
      { $set: { location: '' } }
    );

    if (arrayResult.modifiedCount > 0) {
      console.log(
        `[database] normalized ${arrayResult.modifiedCount} legacy array location value(s)`
      );
    }
  } catch (error) {
    if (error?.codeName === 'NamespaceNotFound' || error?.code === 26) return;
    throw error;
  }
}
