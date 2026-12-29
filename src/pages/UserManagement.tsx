import { useCallback, useEffect, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { api } from "@/integrations/api/client";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { CheckCircle, UserCheck, UserX, Trash2, Eye, UserPlus } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { getErrorMessage } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  username: string | null;
  is_approved: boolean | null;
  requested_role: string;
  created_at: string;
  updated_at: string;
}

interface UserRoleRow {
  user_id: string;
  role: string;
}

export default function UserManagementPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [userRoles, setUserRoles] = useState<UserRoleRow[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [viewTarget, setViewTarget] = useState<UserProfile | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, string>>({});
  const [mutatingUserId, setMutatingUserId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newUser, setNewUser] = useState<{
    full_name: string;
    username: string;
    email: string;
    password: string;
    role: "owner" | "admin" | "technician" | "finance";
  }>({
    full_name: "",
    username: "",
    email: "",
    password: "",
    role: "technician",
  });

  const fetchUsers = async () => {
    const { data: profiles } = await api
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });
    setUsers(profiles || []);

    const { data: roles } = await api
      .from("user_roles")
      .select("user_id, role");
    setUserRoles(roles || []);
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  // ─── Realtime: auto-refresh when users are approved/revoked/deleted ───────
  const buildUsersChannel = useCallback(
    () => {
      const channel = api.channel("users-realtime");
      channel.on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
        fetchUsers();
      });
      channel.on("postgres_changes", { event: "*", schema: "public", table: "user_roles" }, () => {
        fetchUsers();
      });
      return channel;
    },
    [],
  );

  useReconnectableChannel(!!user, buildUsersChannel, fetchUsers);

  const promoteUserRole = async (userId: string, targetRole: string, approve: boolean) => {
    const target = users.find((u) => u.id === userId);
    const validRole = (
      ["owner", "admin", "technician", "finance", "pending"].includes(targetRole)
        ? targetRole
        : "technician"
    ) as "owner" | "admin" | "technician" | "finance" | "pending";

    setMutatingUserId(userId);
    try {
      const { error: rpcError } = await api.rpc("owner_promote_user_role", {
        _target_user_id: userId,
        _new_role: validRole,
        _approve: approve,
      });

      if (rpcError) throw rpcError;

      if (approve) {
        const { data, error } = await api.functions.invoke("send-otp", {
          body: {
            action: "confirm-email",
            purpose: "password_reset",
            userId,
            email: target?.email || "",
          },
        });
        if (error) {
          const msg = await getErrorMessage(error);
          throw new Error(msg);
        }
        if (data?.error) {
          throw new Error(data.error);
        }
      }

      toast.success(
        approve
          ? `User disetujui dengan role "${validRole}" dan email dikonfirmasi.`
          : "Akses user dicabut dan dikembalikan ke status pending."
      );
      await fetchUsers();
    } catch (error) {
      console.error("promote/revoke user error:", error);
      await fetchUsers();
      toast.error(error instanceof Error ? error.message : "Gagal memperbarui role pengguna");
    } finally {
      setMutatingUserId(null);
    }
  };

  const approveUser = async (userId: string, requestedRole: string) => {
    const chosen =
      selectedRoles[userId] ||
      (["owner", "admin", "technician", "finance"].includes(requestedRole)
        ? requestedRole
        : "technician");
    await promoteUserRole(userId, chosen, true);
  };

  const revokeUser = async (userId: string) => {
    await promoteUserRole(userId, "pending", false);
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    
    // Safety check to prevent deleting own account
    if (deleteTarget.id === user?.id) {
      toast.error("Tidak dapat menghapus akun Anda sendiri!");
      setDeleteTarget(null);
      return;
    }

    try {
      const { data, error } = await api.functions.invoke("send-otp", {
        body: { action: "delete-user", userId: deleteTarget.id, email: deleteTarget.email },
      });

      if (error) {
        const msg = await getErrorMessage(error);
        throw new Error(msg);
      }
      if (data?.error) {
        throw new Error(data.error);
      }

      toast.success(`Akun ${deleteTarget.full_name} berhasil dihapus`);
      setDeleteTarget(null);
      fetchUsers();
    } catch (error) {
      console.error("delete user error:", error);
      toast.error(error instanceof Error ? error.message : "Gagal menghapus user");
    }
  };

  const resetNewUser = () => {
    setNewUser({
      full_name: "",
      username: "",
      email: "",
      password: "",
      role: "technician",
    });
  };

  const handleCreateUser = async () => {
    const fullName = newUser.full_name.trim();
    const username = newUser.username.trim().toLowerCase();
    const email = newUser.email.trim().toLowerCase();
    if (!fullName || !username || !email || !newUser.password) {
      toast.error("Semua kolom wajib diisi.");
      return;
    }
    if (newUser.password.length < 8) {
      toast.error("Password minimal 8 karakter.");
      return;
    }
    setCreating(true);
    try {
      const { data, error } = await api.auth.createUser({
        full_name: fullName,
        username,
        email,
        password: newUser.password,
        role: newUser.role,
      });
      if (error) throw new Error(error.message);
      toast.success(`Akun ${data?.user?.full_name || fullName} berhasil dibuat dengan role ${newUser.role}.`);
      setCreateOpen(false);
      resetNewUser();
      await fetchUsers();
    } catch (error) {
      console.error("create user error:", error);
      toast.error(error instanceof Error ? error.message : "Gagal membuat akun");
    } finally {
      setCreating(false);
    }
  };

  const getUserRole = (userId: string) => {
    const role = userRoles.find((r) => r.user_id === userId);
    return role?.role || null;
  };

  const formatDate = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "dd MMMM yyyy, HH:mm", { locale: idLocale });
    } catch {
      return dateStr;
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Kelola User</h1>
            <p className="text-xs text-muted-foreground mt-1">
              Tambah akun staff secara manual. Pendaftaran mandiri dinonaktifkan.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => {
              resetNewUser();
              setCreateOpen(true);
            }}
            className="gradient-primary"
          >
            <UserPlus className="h-4 w-4 mr-1.5" /> Tambah User
          </Button>
        </div>

        <div className="space-y-2">
          {users.map((u) => {
            const currentRole = getUserRole(u.id);
            return (
              <Card key={u.id}>
                <CardContent className="p-4">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="min-w-0 flex-1 w-full">
                      <p className="font-medium truncate">{u.full_name}</p>
                      <p className="text-sm text-muted-foreground truncate">{u.email}</p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        <Badge variant="outline" className="text-xs">
                          {u.requested_role}
                        </Badge>
                        {u.is_approved ? (
                          <Badge className="bg-success text-success-foreground text-xs">
                            <CheckCircle className="h-3 w-3 mr-1" /> Approved
                          </Badge>
                        ) : (
                          <Badge className="bg-warning text-warning-foreground text-xs">
                            Pending Approval
                          </Badge>
                        )}
                        {currentRole && (
                          <Badge variant="secondary" className="text-xs">
                            Role: {currentRole}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 w-full md:w-auto pt-3 mt-1 md:pt-0 md:mt-0 border-t md:border-t-0 justify-end md:justify-start">
                      <Button size="sm" variant="outline" onClick={() => setViewTarget(u)} className="flex-1 md:flex-none">
                        <Eye className="h-3 w-3 mr-1" /> Detail
                      </Button>
                      {user && u.id !== user.id && (
                        <>
                          <Select
                            value={
                              selectedRoles[u.id] ||
                              (currentRole && ["owner", "admin", "technician", "finance"].includes(currentRole)
                                ? currentRole
                                : null) ||
                              (["owner", "admin", "technician", "finance"].includes(u.requested_role)
                                ? u.requested_role
                                : "technician")
                            }
                            onValueChange={(nextRole) => {
                              setSelectedRoles((prev) => ({ ...prev, [u.id]: nextRole }));
                              if (u.is_approved) {
                                void promoteUserRole(u.id, nextRole, true);
                              }
                            }}
                            disabled={mutatingUserId === u.id}
                          >
                            <SelectTrigger className="h-8 w-[120px] text-xs">
                              <SelectValue placeholder="Pilih Role" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="technician">Teknisi</SelectItem>
                              <SelectItem value="admin">Admin</SelectItem>
                              <SelectItem value="finance">Finance</SelectItem>
                              <SelectItem value="owner">Owner</SelectItem>
                            </SelectContent>
                          </Select>
                          {!u.is_approved ? (
                            <Button
                              size="sm"
                              disabled={mutatingUserId === u.id}
                              onClick={() => approveUser(u.id, u.requested_role)}
                              className="gradient-primary flex-1 md:flex-none"
                            >
                              <UserCheck className="h-3 w-3 mr-1" /> Approve
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={mutatingUserId === u.id}
                              onClick={() => revokeUser(u.id)}
                              className="flex-1 md:flex-none"
                            >
                              <UserX className="h-3 w-3 mr-1" /> Revoke
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteTarget(u)}
                            title="Hapus akun"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* View Profile Detail Dialog */}
      <Dialog open={!!viewTarget} onOpenChange={(open) => !open && setViewTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Detail Profil Pengguna</DialogTitle>
          </DialogHeader>
          {viewTarget && (
            <div className="space-y-3">
              <div className="grid grid-cols-[120px_1fr] gap-2 text-sm">
                <span className="text-muted-foreground font-medium">Nama Lengkap</span>
                <span>{viewTarget.full_name}</span>

                <span className="text-muted-foreground font-medium">Email</span>
                <span>{viewTarget.email}</span>

                <span className="text-muted-foreground font-medium">Username</span>
                <span>{viewTarget.username || <span className="italic text-muted-foreground">Belum diatur</span>}</span>

                <span className="text-muted-foreground font-medium">Role Diminta</span>
                <span><Badge variant="outline" className="text-xs">{viewTarget.requested_role}</Badge></span>

                <span className="text-muted-foreground font-medium">Role Aktif</span>
                <span>
                  {getUserRole(viewTarget.id) ? (
                    <Badge variant="secondary" className="text-xs">{getUserRole(viewTarget.id)}</Badge>
                  ) : (
                    <span className="italic text-muted-foreground text-xs">Belum ditetapkan</span>
                  )}
                </span>

                <span className="text-muted-foreground font-medium">Status</span>
                <span>
                  {viewTarget.is_approved ? (
                    <Badge className="bg-success text-success-foreground text-xs">
                      <CheckCircle className="h-3 w-3 mr-1" /> Approved
                    </Badge>
                  ) : (
                    <Badge className="bg-warning text-warning-foreground text-xs">Pending</Badge>
                  )}
                </span>

                <span className="text-muted-foreground font-medium">Terdaftar</span>
                <span className="text-xs">{formatDate(viewTarget.created_at)}</span>

                <span className="text-muted-foreground font-medium">Terakhir Update</span>
                <span className="text-xs">{formatDate(viewTarget.updated_at)}</span>
              </div>

              <div className="pt-2 border-t">
                <p className="text-xs text-muted-foreground italic">
                  🔒 Kata sandi pengguna tidak ditampilkan demi keamanan data pribadi.
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={(open) => !open && setCreateOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tambah Akun Staff</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateUser();
            }}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-user-fullname">Nama Lengkap</Label>
              <Input
                id="new-user-fullname"
                value={newUser.full_name}
                onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
                placeholder="Nama lengkap staff"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-user-username">Username</Label>
              <Input
                id="new-user-username"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                placeholder="contoh: budi.tech"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-user-email">Email</Label>
              <Input
                id="new-user-email"
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="staff@zonaservice.id"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-user-password">Password</Label>
              <Input
                id="new-user-password"
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                placeholder="Minimal 8 karakter"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select
                value={newUser.role}
                onValueChange={(value) =>
                  setNewUser({ ...newUser, role: value as typeof newUser.role })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="technician">Teknisi</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="finance">Finance</SelectItem>
                  <SelectItem value="owner">Owner</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Akun langsung aktif dan email dianggap terkonfirmasi.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
                Batal
              </Button>
              <Button type="submit" disabled={creating} className="gradient-primary">
                {creating ? "Menyimpan..." : "Buat Akun"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete User Confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Hapus Akun Pengguna</AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-sm text-muted-foreground">
            Anda akan menghapus akun <strong>{deleteTarget?.full_name}</strong> ({deleteTarget?.email}) secara permanen dari sistem. 
            Role dan profil pengguna akan dihapus. Tindakan ini <strong>tidak dapat dibatalkan</strong>.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteUser} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Hapus Permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}