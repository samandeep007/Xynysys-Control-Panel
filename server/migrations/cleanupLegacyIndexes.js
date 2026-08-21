import mongoose from 'mongoose';

export async function cleanupLegacyIndexes() {
  const db = mongoose.connection.db;
  if (!db) return;

  const users = db.collection('users');

  let indexes = [];
  try {
    indexes = await users.indexes();
  } catch (error) {
    // Collection may not exist yet on a brand-new database.
    if (error?.codeName === 'NamespaceNotFound' || error?.code === 26) return;
    throw error;
  }

  for (const index of indexes) {
    const locationIsGeo =
      index?.key?.location === '2dsphere' ||
      index?.key?.location === '2d';

    if (locationIsGeo && index.name !== '_id_') {
      console.log(`[database] removing legacy geospatial index: ${index.name}`);
      await users.dropIndex(index.name);
    }
  }
}
