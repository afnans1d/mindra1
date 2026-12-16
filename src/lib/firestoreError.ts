import {
  AccountDeletionStageError,
  DELETION_STAGE_LABELS,
} from './accountDeletionState';
import { auth } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function toArabicErrorMessage(error: unknown): string {
  if (error instanceof AccountDeletionStageError) {
    const stageLabel = DELETION_STAGE_LABELS[error.stage]?.ar || error.stage;
    const rawMsg = (error.message || '').trim();
    if (rawMsg.length > 0) {
      return `فشل حذف الحساب في مرحلة «${stageLabel}»: ${rawMsg}`;
    }
    return `فشل حذف الحساب في مرحلة «${stageLabel}» (${error.code || 'error'}).`;
  }

  const raw = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string } | null)?.code ?? '';

  if (code.includes('auth/popup-blocked') || raw.includes('popup-blocked')) {
    return 'المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة ثم حاول مجددًا.';
  }
  if (code.includes('auth/popup-closed-by-user') || raw.includes('popup-closed-by-user')) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
  }
  if (code.includes('auth/cancelled-popup-request')) {
    return 'تم إلغاء طلب تسجيل الدخول السابق.';
  }
  if (code.includes('auth/unauthorized-domain')) {
    return 'هذا النطاق غير مضاف في Authorized Domains داخل Firebase Console.';
  }
  if (code.includes('auth/operation-not-allowed')) {
    return 'طريقة تسجيل الدخول هذه غير مفعّلة بعد في Firebase Console (Authentication -> Sign-in method).';
  }
  if (code.includes('auth/email-already-in-use')) {
    return 'هذا البريد الإلكتروني مسجل مسبقًا. جرّب تسجيل الدخول بدلًا من ذلك.';
  }
  if (code.includes('auth/invalid-email')) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (code.includes('auth/weak-password')) {
    return 'كلمة المرور ضعيفة؛ استخدم 6 أحرف على الأقل.';
  }
  if (
    code.includes('auth/invalid-credential') ||
    code.includes('auth/wrong-password') ||
    code.includes('auth/user-not-found')
  ) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (
    code.includes('auth/too-many-requests') ||
    code.includes('rate-limit/too-many-requests') ||
    code.includes('resource-exhausted')
  ) {
    return 'محاولات كثيرة متتالية. انتظر قليلًا ثم حاول مرة أخرى.';
  }
  if (code.includes('auth/user-mismatch')) {
    return 'الحساب المختار لا يطابق الحساب المسجّل حاليًا. اختر نفس الحساب للمتابعة.';
  }
  if (code.includes('auth/requires-recent-login')) {
    return 'لأسباب أمنية، يرجى إعادة تسجيل الدخول حديثًا ثم تنفيذ حذف الحساب.';
  }
  if (code.includes('auth/unresolved-deletion-state')) {
    return 'توجد عملية حذف حساب جارية أو غير مكتملة لهذا الحساب. استكمل الحذف أولًا قبل استخدام الحساب.';
  }
  if (code.includes('firestore/delete-incomplete')) {
    return 'تعذر استكمال حذف جميع بيانات الحساب السحابية؛ بقي جزء من البيانات محفوظًا، لذا لم يُحذف حساب المصادقة.';
  }
  if (code.includes('storage/legacy-files-present-spark')) {
    return 'تعذر إكمال حذف الحساب لوجود روابط Firebase Storage قديمة مرتبطة بالحساب لم يتم حذفها بعد.';
  }
  if (code.includes('storage/delete-incomplete')) {
    return 'تعذر استكمال حذف جميع ملفات الحساب؛ لا تزال بعض الملفات موجودة.';
  }
  if (raw.toLowerCase().includes('quota exceeded')) {
    return 'تم بلوغ الحصة المجانية اليومية لخطة Spark. تتجدد الحصة في اليوم التالي.';
  }
  if (raw.toLowerCase().includes('client is offline') || code.includes('unavailable')) {
    return 'الاتصال بالإنترنت غير متاح حاليًا. تحقّق من الشبكة ثم حاول مجددًا.';
  }
  if (raw.includes('Missing or insufficient permissions') || code.includes('permission-denied')) {
    if (auth?.currentUser?.emailVerified) {
      return 'رفضت قاعدة البيانات العملية؛ تحقّق من حالة الحساب أو صلاحيات قواعد Firestore.';
    }
    return 'لا تملك صلاحية تنفيذ هذه العملية أو لم يتم تأكيد البريد الإلكتروني بعد.';
  }

  return 'تعذر إتمام العملية حاليًا. حاول مرة أخرى بعد لحظات.';
}
