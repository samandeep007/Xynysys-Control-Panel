import User from '../models/User.js';

function numberFromId(value = '') {
  const match = /^XYN-(\d{4,})$/.exec(String(value));
  return match ? Number(match[1]) : 0;
}

async function highestEmployeeNumber() {
  // Startup migrations use the native collection API intentionally.
  // Mongoose sanitizeFilter is enabled globally for application queries,
  // and can treat operators such as $exists as values on typed fields.
  const rows = await User.collection
    .find(
      { employeeId: { $type: 'string' } },
      { projection: { employeeId: 1 } }
    )
    .toArray();

  return rows.reduce(
    (highest, user) => Math.max(highest, numberFromId(user.employeeId)),
    0
  );
}

export async function nextEmployeeId() {
  const max = await highestEmployeeNumber();
  return `XYN-${String(max + 1).padStart(4, '0')}`;
}

export async function backfillEmployeeIds() {
  // Use the native MongoDB driver here so migration query operators are not
  // passed through Mongoose schema casting/sanitizeFilter.
  const missing = await User.collection
    .find(
      {
        $or: [
          { employeeId: { $exists: false } },
          { employeeId: null },
          { employeeId: '' }
        ]
      },
      { projection: { _id: 1, createdAt: 1 } }
    )
    .sort({ createdAt: 1, _id: 1 })
    .toArray();

  if (!missing.length) return;

  let next = (await highestEmployeeNumber()) + 1;
  if (!next) next = 1;

  let assigned = 0;

  for (const user of missing) {
    let candidate;

    // Atomic insert-style claim: if a candidate already exists, increment.
    // The unique sparse employeeId index remains the final concurrency guard.
    while (true) {
      candidate = `XYN-${String(next).padStart(4, '0')}`;

      const collision = await User.collection.findOne(
        { employeeId: candidate },
        { projection: { _id: 1 } }
      );

      if (!collision) break;
      next += 1;
    }

    try {
      const result = await User.collection.updateOne(
        {
          _id: user._id,
          $or: [
            { employeeId: { $exists: false } },
            { employeeId: null },
            { employeeId: '' }
          ]
        },
        { $set: { employeeId: candidate } }
      );

      if (result.modifiedCount) {
        assigned += 1;
        next += 1;
      }
    } catch (error) {
      // If another process claimed the same ID during a concurrent startup,
      // advance and retry this user rather than failing the entire service.
      if (error?.code === 11000) {
        next += 1;
        const retryCandidate = `XYN-${String(next).padStart(4, '0')}`;
        const retry = await User.collection.updateOne(
          {
            _id: user._id,
            $or: [
              { employeeId: { $exists: false } },
              { employeeId: null },
              { employeeId: '' }
            ]
          },
          { $set: { employeeId: retryCandidate } }
        );

        if (retry.modifiedCount) {
          assigned += 1;
          next += 1;
        }
      } else {
        throw error;
      }
    }
  }

  if (assigned) {
    console.log(`[startup] assigned employee IDs to ${assigned} existing employee(s)`);
  }
}
