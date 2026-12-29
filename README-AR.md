# لُبسة — نسخة مستقلة للنشر

موقع تجربة ملابس كامل: حسابات Google/Gmail بموافقة صاحب الموقع، 10 تجارب لكل حساب معتمد، رفع صورة قطعة، تصميم كاركتر، توليد واقعي عبر FASHN.

## النشر على Railway (الأسهل)
1. ارفع هذا المجلد إلى GitHub (مستودع جديد).
2. في Railway: New Project ← Deploy from GitHub repo واختر المستودع.
3. في Variables أضف:
   - `FASHN_API_KEY` = مفتاح FASHN مالك
   - `OWNER_PASSWORD` = كلمة سر قوية لإدارة الحسابات
   - `GOOGLE_CLIENT_ID` = (اختياري) لتفعيل زر الدخول بـ Google
4. في Settings ← Networking اضغط Generate Domain حتى يطلع رابط الموقع.
5. افتح الرابط، سجّل حساباً تجريبياً، وادخل قسم «لصاحب الموقع» بكلمة السر ووافق على الحساب.

## تفعيل زر Google
1. Google Cloud Console ← APIs & Services ← Credentials ← Create OAuth client ID ← Web application.
2. في Authorized JavaScript origins أضف رابط موقعك (مثل https://your-app.up.railway.app).
3. انسخ Client ID وحطه بمتغير `GOOGLE_CLIENT_ID` في Railway.
4. في OAuth consent screen انشر التطبيق (In production) حتى يدخل أي زبون بجيميله.

## ملاحظات
- البيانات تنحفظ بملف data.json داخل السيرفر. على Railway أضف Volume واربطه بمجلد المشروع حتى ما تضيع البيانات عند إعادة النشر، أو انقل البيانات لقاعدة بيانات لاحقاً.
- كل توليد يكلف رصيد FASHN واحداً؛ الحد اليومي الافتراضي 200 ويمكن تغييره بمتغير `DAILY_CAP`.
- التشغيل محلياً: `node server.js` ثم افتح http://localhost:3000
