import cron from "node-cron";
import userModel from "../models/user.model";
import iuranModel from "../models/iuran.model";
import { IURAN_AMOUNT, IURAN_STATUS, ROLES, USER_STATUS } from "../utils/constants";
import { getCurrentPeriod } from "../utils/period";

export function startMonthlyIuranGeneration() {
  // Run on 1st of every month at 00:01 AM - Create iuran for the current month only
  cron.schedule("1 0 1 * *", async () => {
    try {
      const currentPeriod = getCurrentPeriod();
      console.log(`Creating monthly iuran for all users for period ${currentPeriod}...`);

      // Find all ACTIVE users EXCEPT ADMIN (skip inactive, away, moved, and deleted users)
      const users = await userModel
        .find({
          role: { $ne: ROLES.ADMIN },
          status: USER_STATUS.ACTIVE,
          isDeleted: { $ne: true },
        })
        .select("_id role status");

      console.log(`Found ${users.length} users (excluding ADMIN)`);

      // 1 query untuk tahu siapa yang sudah punya iuran periode ini (mis. bayar di muka),
      // lalu 1 insertMany untuk sisanya. Sebelumnya: findOne + create per user.
      const existing = await iuranModel
        .find({
          user: { $in: users.map((u) => u._id) },
          period: currentPeriod,
          type: "regular",
        })
        .select("user")
        .lean();
      const hasIuran = new Set(existing.map((i) => i.user.toString()));

      const newIuran = users
        .filter((u) => !hasIuran.has(u._id.toString()))
        .map((u) => ({
          user: u._id,
          period: currentPeriod,
          amount: String(IURAN_AMOUNT),
          type: "regular",
          status: IURAN_STATUS.UNPAID,
        }));

      if (newIuran.length > 0) {
        await iuranModel.insertMany(newIuran);
      }
      const createdCount = newIuran.length;

      console.log(`Monthly iuran created: ${createdCount} records for period ${currentPeriod}!`);
    } catch (error) {
      console.error("Error creating monthly iuran:", error);
    }
  });

  console.log("Monthly iuran generation scheduled: 1st of every month at 00:01 AM");
}
