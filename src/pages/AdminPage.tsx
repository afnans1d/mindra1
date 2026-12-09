import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  History,
  Info,
  Laptop,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext';
import { useAuth } from '../hooks/useAuth';
import { PRIMARY_ADMIN_EMAIL } from '../lib/adminConfig';
import { toArabicErrorMessage } from '../lib/firestoreError';
import {
  applyAdminUserDecision,
  fetchAdminReviewLogs,
  fetchAllUsersWithDevices,
  removeUserDeviceSlot,
  resetAllUserDevices,
  type AdminUserDecisionAction,
} from '../services/adminService';
import type {
  AccountStatus,
  AdminActionType,
  AdminReviewLog,
  AdminUserRecord,
  DeviceSlotId,
} from '../types/user';

type AdminFilter = 'all' | 'pending' | 'approved' | 'suspended' | 'rejected' | 'revoked';
type AdminTab = 'users' | 'logs';

interface PendingConfirmAction {
  target: AdminUserRecord;
  kind: 'decision' | 'remove_device' | 'reset_devices';
  decision?: AdminUserDecisionAction;
  slotId?: DeviceSlotId;
}

export const AdminPage: React.FC = () => {
  const { user, isAdmin, isApprovedAndLicensed } = useAuth();
  const { locale, isRtl, t } = useLocale();

  const [tab, setTab] = useState<AdminTab>('users');
  const [filter, setFilter] = useState<AdminFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [logs, setLogs] = useState<AdminReviewLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noteByUid, setNoteByUid] = useState<Record<string, string>>({});
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const [fetchedUsers, fetchedLogs] = await Promise.all([
        fetchAllUsersWithDevices(),
        fetchAdminReviewLogs(100),
      ]);
      setUsers(fetchedUsers);
      setLogs(fetchedLogs);
    } catch (err) {
      setErrorMessage(toArabicErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void loadAdminData();
    }
  }, [isAdmin, loadAdminData]);

  const counts = useMemo(() => {
    const c = {
      all: users.length,
      pending: 0,
      approved: 0,
      suspended: 0,
      rejected: 0,
      revoked: 0,
    };
    for (const u of users) {
      if (u.accountStatus === 'pending') c.pending += 1;
      else if (u.accountStatus === 'suspended') c.suspended += 1;
      else if (u.accountStatus === 'rejected') c.rejected += 1;
      else if (u.accountStatus === 'approved' && u.licenseStatus === 'active') c.approved += 1;
      if (u.licenseStatus === 'revoked') c.revoked += 1;
    }
    return c;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'pending' && u.accountStatus !== 'pending') return false;
      if (
        filter === 'approved' &&
        !(u.accountStatus === 'approved' && u.licenseStatus === 'active')
      ) {
        return false;
      }
      if (filter === 'suspended' && u.accountStatus !== 'suspended') return false;
      if (filter === 'rejected' && u.accountStatus !== 'rejected') return false;
      if (filter === 'revoked' && u.licenseStatus !== 'revoked') return false;

      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [filter, searchQuery, users]);

  // Strict UI fail-safe (Firestore Rules enforce isAdmin() independently on the backend)
  if (!isAdmin) {
    return null;
  }

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  };

  const getAccountStatusBadge = (u: AdminUserRecord) => {
    const status: AccountStatus = u.accountStatus;
    if (status === 'approved' && u.licenseStatus === 'active') {
      return {
        label: t('مقبول • نشط', 'Approved • Active'),
        style: {
          backgroundColor: 'var(--pastel-sage-bg)',
          color: 'var(--pastel-sage-fg)',
          borderColor: 'var(--pastel-sage-border)',
        },
      };
    }
    if (status === 'suspended') {
      return {
        label: t('موقوف مؤقتًا', 'Suspended'),
        style: {
          backgroundColor: 'var(--pastel-amber-bg)',
          color: 'var(--pastel-amber-fg)',
          borderColor: 'var(--pastel-amber-border)',
        },
      };
    }
    if (status === 'rejected') {
      return {
        label: t('مرفوض', 'Rejected'),
        style: {
          backgroundColor: 'var(--pastel-coral-bg)',
          color: 'var(--pastel-coral-fg)',
          borderColor: 'var(--pastel-coral-border)',
        },
      };
    }
    if (u.licenseStatus === 'revoked') {
      return {
        label: t('الترخيص ملغى', 'License Revoked'),
        style: {
          backgroundColor: 'var(--pastel-coral-bg)',
          color: 'var(--pastel-coral-fg)',
          borderColor: 'var(--pastel-coral-border)',
        },
      };
    }
    return {
      label: t('بانتظار المراجعة', 'Pending'),
      style: {
        backgroundColor: 'var(--pastel-honey-bg)',
        color: 'var(--pastel-honey-fg)',
        borderColor: 'var(--pastel-honey-border)',
      },
    };
  };

  const getActionLabel = (action: AdminActionType): string => {
    switch (action) {
      case 'approve':
        return t('قبول ومنح ترخيص مدى الحياة', 'Approve & Grant Lifetime License');
      case 'reject':
        return t('رفض الحساب (مع حفظ البيانات)', 'Reject (Data Preserved)');
      case 'suspend':
        return t('إيقاف مؤقت', 'Suspend Account');
      case 'reactivate':
        return t('إعادة التفعيل', 'Reactivate');
      case 'revoke_license':
        return t('إلغاء الترخيص', 'Revoke License');
      case 'remove_device':
        return t('إزالة جهاز', 'Remove Device');
      case 'reset_devices':
        return t('تصفير جميع الأجهزة', 'Reset All Devices');
    }
  };

  const executeConfirmAction = async () => {
    if (!confirmAction || !user || busyUid) return;
    const { target, kind, decision, slotId } = confirmAction;
    const note = noteByUid[target.uid] || '';
    setBusyUid(target.uid);
    setBannerMessage(null);
    setErrorMessage(null);

    try {
      if (kind === 'decision' && decision) {
        await applyAdminUserDecision({
          actor: user,
          target,
          action: decision,
          note,
        });
        setBannerMessage(
          `${getActionLabel(decision)} — ${target.email || target.displayName || target.uid}`
        );
      } else if (kind === 'remove_device' && slotId) {
        await removeUserDeviceSlot({
          actor: user,
          target,
          slotId,
          note,
        });
        setBannerMessage(
          t(
            `تمت إزالة ${slotId === 'slot_1' ? 'الجهاز 1' : 'الجهاز 2'} لحساب ${target.email || target.uid}.`,
            `Removed ${slotId} for ${target.email || target.uid}.`
          )
        );
      } else if (kind === 'reset_devices') {
        await resetAllUserDevices({
          actor: user,
          target,
          note,
        });
        setBannerMessage(
          t(
            `تم تصفير جميع أجهزة الحساب ${target.email || target.uid}.`,
            `Reset all devices for ${target.email || target.uid}.`
          )
        );
      }
      setConfirmAction(null);
      setNoteByUid((prev) => ({ ...prev, [target.uid]: '' }));
      await loadAdminData();
    } catch (err) {
      setErrorMessage(toArabicErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const filterOptions: Array<{ key: AdminFilter; label: string; count: number }> = [
    { key: 'all', label: t('الكل', 'All'), count: counts.all },
    { key: 'pending', label: t('بانتظار المراجعة', 'Pending'), count: counts.pending },
    { key: 'approved', label: t('مفعّل', 'Active'), count: counts.approved },
    { key: 'suspended', label: t('موقوف', 'Suspended'), count: counts.suspended },
    { key: 'rejected', label: t('مرفوض', 'Rejected'), count: counts.rejected },
    { key: 'revoked', label: t('ملغى الترخيص', 'Revoked'), count: counts.revoked },
  ];

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6 pb-8">
      {/* Admin Header Card */}
      <section className="ios-glass-floating rounded-[2rem] p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>{t('لوحة الإدارة المعتمدة', 'Authorized Admin Console')}</span>
              <span dir="ltr" className="opacity-80">
                ({PRIMARY_ADMIN_EMAIL})
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {t('إدارة الحسابات والتراخيص والأجهزة', 'Accounts, Licenses & Devices Management')}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed max-w-3xl">
              {t(
                'مراجعة الحسابات الجديدة والقديمة، منح تراخيص مدى الحياة (بحد أقصى جهازين لكل حساب)، تجميد الوصول أو إعادة التفعيل دون حذف البيانات، وإدارة الأجهزة المسجلة.',
                'Review new and legacy accounts, grant lifetime licenses (max 2 devices per account), freeze or reactivate access without deleting user data, and manage registered devices.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition ${
                tab === 'users' ? 'mindra-gradient-bg' : 'ios-glass-subtle hover:opacity-90'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>{t('الحسابات', 'Accounts')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition ${
                tab === 'logs' ? 'mindra-gradient-bg' : 'ios-glass-subtle hover:opacity-90'
              }`}
            >
              <History className="h-4 w-4" />
              <span>{t('سجل المراجعة', 'Audit Log')}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAdminData()}
              disabled={loading}
              aria-label={t('تحديث القائمة', 'Refresh list')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full ios-glass-subtle hover:opacity-90 active:scale-95 transition"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {!isApprovedAndLicensed && (
          <div
            style={{
              backgroundColor: 'var(--pastel-mistyBlue-bg)',
              color: 'var(--pastel-mistyBlue-fg)',
              borderColor: 'var(--pastel-mistyBlue-border)',
            }}
            className="rounded-2xl border px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5"
          >
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {t(
                'ملاحظة: حسابك الإداري مسجل حاليًا بانتظار التفعيل لمساحة المتابعة الشخصية. يمكنك قبول حسابك من القائمة أدناه لفتح صفحات العادات والإحصائيات.',
                'Note: Your personal tracker workspace is awaiting activation. Approve your own account below to unlock Habits, Stats, and Calendar pages.'
              )}
            </span>
          </div>
        )}

        {/* Filter & Search when viewing users */}
        {tab === 'users' && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap gap-2">
              {filterOptions.map((item) => {
                const active = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'mindra-gradient-bg'
                        : 'ios-glass-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="opacity-80">({item.count})</span>
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search
                className={`h-4 w-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 ${
                  isRtl ? 'right-4' : 'left-4'
                }`}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  'ابحث بالاسم أو البريد الإلكتروني أو المعرّف (UID)...',
                  'Search by name, email, or UID...'
                )}
                className={`w-full rounded-full ios-glass-subtle py-2.5 text-sm outline-none border border-[var(--border-hairline)] focus:border-[var(--border-strong)] ${
                  isRtl ? 'pr-11 pl-4' : 'pl-11 pr-4'
                }`}
              />
            </div>
          </div>
        )}
      </section>

      {bannerMessage && (
        <div
          style={{
            backgroundColor: 'var(--pastel-sage-bg)',
            color: 'var(--pastel-sage-fg)',
            borderColor: 'var(--pastel-sage-border)',
          }}
          className="rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          style={{
            backgroundColor: 'var(--pastel-coral-bg)',
            color: 'var(--pastel-coral-fg)',
            borderColor: 'var(--pastel-coral-border)',
          }}
          className="rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium flex items-center gap-2"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Confirmation Banner Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-md ios-glass-floating rounded-[2rem] p-6 space-y-4">
            <h2 className="text-lg font-bold">
              {t('تأكيد القرار الإداري', 'Confirm Admin Decision')}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {confirmAction.kind === 'decision' && confirmAction.decision
                ? `${getActionLabel(confirmAction.decision)} — ${
                    confirmAction.target.displayName || confirmAction.target.email
                  }`
                : confirmAction.kind === 'remove_device'
                  ? t(
                      `هل تريد إزالة ${
                        confirmAction.slotId === 'slot_1' ? 'الجهاز 1' : 'الجهاز 2'
                      } من حساب ${confirmAction.target.email || confirmAction.target.uid}؟`,
                      `Remove ${confirmAction.slotId} from ${confirmAction.target.email}?`
                    )
                  : t(
                      `هل تريد تصفير جميع الأجهزة المسجلة لحساب ${
                        confirmAction.target.email || confirmAction.target.uid
                      }؟`,
                      `Reset all registered devices for ${confirmAction.target.email}?`
                    )}
            </p>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-muted)] block">
                {t('ملاحظة اختيارية (تُحفظ في سجل المراجعة)', 'Optional review note (saved in audit log)')}
              </label>
              <input
                type="text"
                maxLength={400}
                value={noteByUid[confirmAction.target.uid] || ''}
                onChange={(e) =>
                  setNoteByUid((prev) => ({
                    ...prev,
                    [confirmAction.target.uid]: e.target.value,
                  }))
                }
                placeholder={t('اكتب سبب القرار إن وجد...', 'Optional reason or note...')}
                className="w-full rounded-xl ios-glass-subtle border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                disabled={Boolean(busyUid)}
                onClick={() => void executeConfirmAction()}
                className="flex-1 rounded-full mindra-gradient-bg px-4 py-2.5 text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition"
              >
                {busyUid
                  ? t('جارٍ التنفيذ...', 'Applying...')
                  : t('تأكيد التنفيذ', 'Confirm')}
              </button>
              <button
                type="button"
                disabled={Boolean(busyUid)}
                onClick={() => setConfirmAction(null)}
                className="flex-1 rounded-full ios-glass-subtle px-4 py-2.5 text-sm font-medium hover:opacity-90 transition"
              >
                {t('إلغاء', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Users List */}
      {tab === 'users' && (
        <section className="space-y-4">
          {loading && users.length === 0 ? (
            <div className="ios-glass rounded-[1.75rem] p-8 text-center text-sm text-[var(--text-muted)]">
              {t('جارٍ تحميل قائمة الحسابات...', 'Loading accounts...')}
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="ios-glass rounded-[1.75rem] p-8 text-center text-sm text-[var(--text-muted)]">
              {t('لا توجد حسابات مطابقة للتصفية الحالية.', 'No accounts match this filter.')}
            </div>
          ) : (
            filteredUsers.map((u) => {
              const badge = getAccountStatusBadge(u);
              const isBusy = busyUid === u.uid;
              const isSelfAdmin = u.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;

              return (
                <article
                  key={u.uid}
                  className="ios-glass rounded-[1.75rem] p-5 sm:p-6 space-y-4"
                >
                  {/* Top Info Row */}
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base sm:text-lg font-bold">
                          {u.displayName || t('بدون اسم', 'Unnamed User')}
                        </h2>
                        <span
                          style={badge.style}
                          className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                        >
                          {badge.label}
                        </span>
                        {u.isLegacyUnmigrated && (
                          <span
                            style={{
                              backgroundColor: 'var(--pastel-lavender-bg)',
                              color: 'var(--pastel-lavender-fg)',
                              borderColor: 'var(--pastel-lavender-border)',
                            }}
                            className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                          >
                            {t('حساب قديم • بانتظار التفعيل', 'Legacy • Pending')}
                          </span>
                        )}
                        {isSelfAdmin && (
                          <span className="inline-flex items-center gap-1 rounded-full ios-glass-subtle px-2.5 py-0.5 text-[11px] font-semibold">
                            <ShieldCheck className="h-3 w-3" />
                            <span>{t('حساب الإدارة', 'Admin')}</span>
                          </span>
                        )}
                      </div>

                      <div className="text-xs sm:text-sm text-[var(--text-secondary)] break-all" dir="ltr">
                        {u.email || '—'}
                      </div>

                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] sm:text-xs text-[var(--text-muted)]">
                        <span>
                          {t('تاريخ التسجيل:', 'Registered:')} {formatDate(u.createdAt)}
                        </span>
                        <span>
                          {t('الترخيص:', 'License:')}{' '}
                          {u.licenseType === 'lifetime' && u.licenseStatus === 'active'
                            ? t('مدى الحياة (نشط)', 'Lifetime (Active)')
                            : u.licenseStatus === 'revoked'
                              ? t('ملغى', 'Revoked')
                              : t('غير مفعّل', 'Inactive')}
                        </span>
                        <span>
                          {t('الأجهزة:', 'Devices:')} {u.devices.length}/{u.maxDevices}
                        </span>
                        {u.reviewedAt && (
                          <span>
                            {t('آخر مراجعة:', 'Reviewed:')} {formatDate(u.reviewedAt)}
                          </span>
                        )}
                      </div>

                      {u.reviewNote && (
                        <div className="text-xs text-[var(--text-secondary)] pt-1">
                          <span className="font-semibold">{t('الملاحظة:', 'Note:')}</span>{' '}
                          {u.reviewNote}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap gap-2 shrink-0">
                      {u.accountStatus === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({ target: u, kind: 'decision', decision: 'approve' })
                            }
                            style={{
                              backgroundColor: 'var(--pastel-sage-bg)',
                              color: 'var(--pastel-sage-fg)',
                              borderColor: 'var(--pastel-sage-border)',
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-60 transition"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{t('قبول وتفعيل', 'Approve')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({ target: u, kind: 'decision', decision: 'reject' })
                            }
                            style={{
                              backgroundColor: 'var(--pastel-coral-bg)',
                              color: 'var(--pastel-coral-fg)',
                              borderColor: 'var(--pastel-coral-border)',
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-60 transition"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{t('رفض', 'Reject')}</span>
                          </button>
                        </>
                      )}

                      {u.accountStatus === 'approved' && u.licenseStatus === 'active' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({ target: u, kind: 'decision', decision: 'suspend' })
                            }
                            style={{
                              backgroundColor: 'var(--pastel-amber-bg)',
                              color: 'var(--pastel-amber-fg)',
                              borderColor: 'var(--pastel-amber-border)',
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-60 transition"
                          >
                            <PauseCircle className="h-3.5 w-3.5" />
                            <span>{t('إيقاف مؤقت', 'Suspend')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({
                                target: u,
                                kind: 'decision',
                                decision: 'revoke_license',
                              })
                            }
                            style={{
                              backgroundColor: 'var(--pastel-coral-bg)',
                              color: 'var(--pastel-coral-fg)',
                              borderColor: 'var(--pastel-coral-border)',
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-60 transition"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>{t('إلغاء الترخيص', 'Revoke License')}</span>
                          </button>
                        </>
                      )}

                      {(u.accountStatus === 'rejected' ||
                        u.accountStatus === 'suspended' ||
                        u.licenseStatus === 'revoked') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setConfirmAction({
                              target: u,
                              kind: 'decision',
                              decision: 'reactivate',
                            })
                          }
                          style={{
                            backgroundColor: 'var(--pastel-sage-bg)',
                            color: 'var(--pastel-sage-fg)',
                            borderColor: 'var(--pastel-sage-border)',
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold hover:opacity-90 disabled:opacity-60 transition"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t('إعادة التفعيل', 'Reactivate')}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Devices Panel */}
                  <div className="ios-glass-subtle rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <Laptop className="h-3.5 w-3.5" />
                        <span>
                          {t('الأجهزة المسجلة', 'Registered Devices')} ({u.devices.length}/
                          {u.maxDevices})
                        </span>
                      </div>

                      {u.devices.length > 0 && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setConfirmAction({ target: u, kind: 'reset_devices' })
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] px-3 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 transition"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{t('تصفير جميع الأجهزة', 'Reset All Devices')}</span>
                        </button>
                      )}
                    </div>

                    {u.devices.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        {t('لا توجد أجهزة مسجلة لهذا الحساب حاليًا.', 'No devices registered yet.')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {u.devices.map((dev) => (
                          <div
                            key={dev.slotId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{dev.label}</div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate" dir="ltr">
                                {dev.slotId} • {dev.deviceId.slice(0, 14)}… •{' '}
                                {formatDate(dev.lastSeenAt || dev.createdAt)}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setConfirmAction({
                                  target: u,
                                  kind: 'remove_device',
                                  slotId: dev.slotId,
                                })
                              }
                              aria-label={t('إزالة الجهاز', 'Remove device')}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--pastel-coral-fg)] hover:opacity-80 disabled:opacity-50 shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('إزالة', 'Remove')}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* Audit Logs Tab */}
      {tab === 'logs' && (
        <section className="space-y-3">
          {loading && logs.length === 0 ? (
            <div className="ios-glass rounded-[1.75rem] p-8 text-center text-sm text-[var(--text-muted)]">
              {t('جارٍ تحميل سجل المراجعة...', 'Loading review logs...')}
            </div>
          ) : logs.length === 0 ? (
            <div className="ios-glass rounded-[1.75rem] p-8 text-center text-sm text-[var(--text-muted)]">
              {t('لا توجد قرارات مسجلة في السجل بعد.', 'No admin decisions recorded yet.')}
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="ios-glass rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{getActionLabel(log.action)}</span>
                    <span className="text-[var(--text-muted)]">•</span>
                    <span className="font-medium truncate">
                      {log.targetDisplayName || log.targetEmail || log.targetUid}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-1">
                    <span dir="ltr">{log.targetEmail || log.targetUid}</span>
                    <span>
                      {log.previousAccountStatus} → {log.nextAccountStatus} ({log.previousLicenseStatus} →{' '}
                      {log.nextLicenseStatus})
                    </span>
                  </div>
                  {log.note && (
                    <p className="text-xs text-[var(--text-secondary)]">{log.note}</p>
                  )}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] shrink-0 space-y-0.5 sm:text-end">
                  <div className="flex items-center gap-1 sm:justify-end">
                    <Clock className="h-3 w-3" />
                    <span>{formatDate(log.createdAt)}</span>
                  </div>
                  <div dir="ltr">{log.actorEmail}</div>
                </div>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
};
