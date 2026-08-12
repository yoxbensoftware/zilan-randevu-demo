# Zilan Hastanesi - Statik Müşteri Demo Paketi

Bu depo; web sitesi, salt-okunur admin vitrini ve randevu prototipini müşteri değerlendirmesi için ayrı rotalarda sunan statik demo paketidir.

- `/` — web sitesi demosu
- `/admin/` — salt-okunur admin ekranları vitrini
- `/randevu/` — hasta randevu prototipi
- `/randevu/yonetim.html` — sentetik randevu yönetimi

- Gerçek hasta, sağlık, iletişim veya kimlik verisi toplamaz.
- Sunucu tarafı randevu kilidi, kimlik doğrulama ve JSON veri katmanı içermez.
- Etkileşimler yalnız açık tarayıcı sekmesinin belleğinde simüle edilir ve sayfa yenilenince sıfırlanır.
- Production sistemi veya sağlık hizmeti değildir.

Gerçek ASP.NET Web Forms prototipi ayrı, özel kaynak depoda tutulur. Production geçişi için ilişkisel veritabanı, güvenli kimlik, KVKK, staging ve operasyon kapıları tamamlanmalıdır.
