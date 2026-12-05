# MINDRA — مساحتك اليومية الهادئة

تطبيق ويب عربي متجاوب (`RTL`) لتنظيم الحياة اليومية، متابعة العادات الإيجابية والسلبية، التخطيط الشهري، اليوميات والامتنان والمزاج، الأهداف الشهرية، والإحصائيات الواقعية المعتمدة على بيانات المستخدم الفعلية.

---

## 1. المتطلبات
- **Node.js LTS** (الإصدار 20 أو أحدث) مع `npm`.
- حساب **Firebase** على خطة **Spark المجانية** (دون ربط بطاقة أو حساب فوترة).
- حساب **GitHub** (المستودع الموجود: `https://github.com/afnans1d/MINDRA.git`).

---

## 2. التثبيت والتشغيل المحلي

1. تثبيت الاعتمادات:
   ```bash
   npm install
   ```
2. إنشاء ملف البيئة المحلي `.env` انطلاقًا من `.env.example` (إذا كنت تشغّل محليًا خارج Google AI Studio):
   ```bash
   cp .env.example .env
   ```
   ثم املأ قيم مشروعك في `.env`:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID` (`mindra-490a6`)
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_FIRESTORE_DATABASE_ID` (إذا كانت قاعدة البيانات مسماة، مثل قاعدة AI Studio، أو اتركه فارغًا لقاعدة `(default)`)

3. تشغيل بيئة التطوير:
   ```bash
   npm run dev
   ```
4. التحقق من الأنواع البرمجية:
   ```bash
   npm run typecheck
   ```
5. الفحص البرمجي وقواعد Firestore:
   ```bash
   npm run lint
   ```
6. تشغيل الاختبارات المنطقية:
   ```bash
   npm run test
   ```
7. بناء نسخة الإنتاج:
   ```bash
   npm run build
   ```

---

## 3. طريقة حساب نسب الالتزام والسلاسل في الإحصائيات
- **الأيام المستحقة (`dueDays`)**: تُحسب فقط الأيام الواقعة ضمن نطاق التاريخ المحدد من تاريخ إنشاء العادة حتى اليوم الحالي (`todayKey` بالتوقيت المحلي).
- **الأيام المستقبلية وأيام الراحة**: لا تُحتسب الأيام المستقبلية ولا الأيام غير المحددة في جدول العادة (`specific_days`) ولا الأيام المُعلّمة بـ `skipped` كإخفاق.
- **العادات ذات الهدف الأسبوعي (`weekly_target`)**: تُقيّم أسبوعيًا بناءً على عدد مرات الإنجاز مقارنة بالهدف الأسبوعي المطلوب دون معاقبة الأيام الفردية.
- **عدم التكرار**: يستخدم كل سجل إنجاز معرفًا موحدًا `${habitId}_${dateKey}` بحيث لا يُحسب اليوم الواحد مرتين أبدًا.

---

## 4. إعداد Firebase Console (خطة Spark المجانية)
1. افتح مشروعك في Firebase Console: `mindra-490a6`.
2. تأكد من أن خطة المشروع هي **Spark** (مجانية، ولا تربط أي Billing Account).
3. في **Authentication -> Sign-in method**:
   - فعّل **Google**.
   - فعّل **Email/Password**.
4. في **Authentication -> Settings -> Authorized domains**:
   - تأكد من وجود `localhost` ونطاق النشر (`mindra-490a6.web.app` و`mindra-490a6.firebaseapp.com` وأي نطاق معاينة).
5. في **Cloud Firestore**:
   - تأكد من تفعيل قاعدة البيانات واستخدام قواعد الإنتاج `firestore.rules`.

### ملاحظة مهمة حول حصص Spark
خطة **Spark** مجانية ضمن حصص استخدام يومية/شهرية محددة من Firebase؛ عند تجاوز حصة أحد المنتجات (مثل عدد القراءات اليومية في Firestore) تتوقف الخدمة مؤقتًا حتى دورة الاستخدام التالية دون فرض رسوم تلقائية، لذا يعتمد التطبيق على استعلامات مقتصدة وعزل القراءات دون مستمعين غير ضروريين.

---

## 5. نشر القواعد والتطبيق عبر Firebase CLI

1. تثبيت Firebase CLI (إن لم يكن مثبتًا):
   ```bash
   npm install -g firebase-tools
   ```
2. تسجيل الدخول:
   ```bash
   firebase login
   ```
3. ربط المجلد المحلي بمشروعك الموجود (`mindra-490a6`):
   ```bash
   firebase use --add
   ```
   اختر `mindra-490a6` من القائمة.
4. نشر قواعد الأمان:
   ```bash
   firebase deploy --only firestore:rules
   ```
5. بناء التطبيق ونشره على Firebase Hosting:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```

---

## 6. رفع المشروع إلى مستودع GitHub الموجود (من Mac Terminal)

1. تأكد قبل أي خطوة أن ملف `.env` غير متتبع في Git (تمت إضافته إلى `.gitignore`):
   ```bash
   git status
   ```
2. إذا لم يكن المجلد مهيأً بعد بـ Git:
   ```bash
   git init
   git branch -M main
   git remote add origin https://github.com/afnans1d/MINDRA.git
   ```
   *(إذا كان المستودع يحتوي على تعديلات مسبقة، نفّذ `git pull origin main --rebase` أولًا للحفاظ على السجل).*
3. إضافة الملفات والرفع:
   ```bash
   git add .
   git commit -m "Build MINDRA web application with Firebase Spark integration"
   git push -u origin main
   ```
4. **تحقق أمان**: تأكد من عدم وجود أي ملف `.env` أو ملف مفاتيح خدمة (`*service-account*.json`) ضمن الملفات المرفوعة.
