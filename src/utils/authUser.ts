import userModel from "../models/user.model";
import { USER_STATUS } from "./constants";
import { IUserToken } from "./interface";

// JWT berlaku 1 jam, jadi token user yang sudah dihapus / pindah / diganti role-nya
// masih "valid" secara kriptografi. Fungsi ini mencocokkan token dengan data terbaru di DB.
// Mengembalikan null jika akun tidak boleh lagi mengakses API.
export async function resolveActiveUser(
  tokenUser: IUserToken
): Promise<IUserToken | null> {
  if (!tokenUser?.id) return null;

  const dbUser = await userModel
    .findById(tokenUser.id)
    .select("role status isDeleted")
    .lean();

  if (!dbUser || dbUser.isDeleted || dbUser.status === USER_STATUS.MOVED) {
    return null;
  }

  // Role diambil dari DB (bukan dari token) supaya perubahan role langsung berlaku
  return { ...tokenUser, role: dbUser.role as IUserToken["role"] };
}
