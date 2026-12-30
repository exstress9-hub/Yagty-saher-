# Ýagty Şäher — Kurulum ve Yönetim Rehberi

Bu proje FastAPI + SQLite tabanlı tek parça bir web uygulamasıdır. Ek veritabanı sunucusu gerektirmez; tüm veriler `data/app.db`, yüklenen medya dosyaları `uploads/` klasöründe tutulur.

---

## 1. Yerel Bilgisayarda İlk Kurulum (Windows / Linux / macOS)

### Adım 1 — Python paketlerini kurun
```bash
pip install -r requirements.txt
```

### Adım 2 — `.env` dosyasını kontrol edin
Örnek dosya: `.env.example`.

- **Gmail 2FA kodu için:** Google Hesabı → Güvenlik → 2 Adımlı Doğrulama → **Uygulama Şifreleri** bölümünden 16 haneli şifre oluşturup `SMTP_PASS` alanına yazın.
- **Kodların gideceği adres:** `.env` dosyasında `ADMIN_CODE_EMAIL=admin@example.com` alanına kendi yönetici e-posta adresinizi yazın.
- **Yerel LAN Wi-Fi testi için (telefondan/tabletten erişim):** `.env` içine aşağıdaki ayarları ekleyin (HTTPS olmayan yerel ağ IP'lerinde admin oturum ve kalıcı cihaz çerezlerinin çalışması için `COOKIE_SECURE=0` olmalıdır):
  ```env
  HOST=0.0.0.0
  COOKIE_SECURE=0
  ```
  Sunucu başladığında konsolda `LAN Wi-Fi : http://<LAN-IP>:8000` adresi otomatik yazdırılır; aynı Wi-Fi ağındaki telefon/tablet tarayıcısından bu adresi açarak hem siteyi hem admin panelini kullanabilirsiniz. (Windows Güvenlik Duvarı sorarsa özel ağlar için Python'a izin verin.)
- **Otomatik çeviri (TM → RU / EN) için (isteğe bağlı):** [Google AI Studio](https://aistudio.google.com/apikey) üzerinden ücretsiz Gemini API anahtarı alıp `.env` içine ekleyin:
  ```env
  GEMINI_API_KEY=AIza...
  ```

E-posta bağlantısını test etmek için:
```bash
python manage.py test-mail
```

### Adım 3 — Müdür hesabını oluşturun
Müdür hesabı güvenlik nedeniyle yalnızca terminalden oluşturulur (web üzerinden Müdür eklenemez veya silinemez):
```bash
python manage.py create-director
```
> Şifre en az 10 karakter olmalı ve en az 1 harf + 1 rakam içermelidir.

### Adım 4 — Sunucuyu başlatın
```bash
python server.py
```
Tarayıcı `http://127.0.0.1:8000` adresinde açılır.

### Adım 5 — Bu cihazı tek kilitli Müdür cihazı yapın
1. Sitenin en altındaki (footer) **`Help`** bağlantısına tıklayın.
2. Müdür kullanıcı adı + şifrenizi girin ve `ADMIN_CODE_EMAIL` adresine gelen 6 haneli kodu onaylayın.
3. Doğrulama tamamlandığında **bu tarayıcı/cihaz tek kilitli Müdür cihazı olur**: oturumunuz kalıcıdır, çıkış yapsanız bile tekrar kod istemez ve **başka hiçbir cihaz Müdür hesabına giremez**.
4. Bilgisayarınızı değiştirmeniz gerekirse sunucu terminalinden `python manage.py reset-director-device` komutuyla kilidi sıfırlayabilirsiniz.

---

## 2. Güvenlik, 3 Admin Bölmesi ve Roller Özeti

Sistem **1 Kilitli Müdür Cihazı + 3 Admin Bölmesi (`Bölme 1`, `Bölme 2`, `Bölme 3`)** yapısıyla çalışır (toplam en fazla 4 cihaz):

| Özellik | Müdür (1 kilitli cihaz) | Admin (3 bölme, her cihaz 1 bölme) |
|---|---|---|
| Ürün ekle / düzenle / sil / stok / fotoğraf / 3D `.glb` | Evet | Evet |
| AI çeviri (TM → RU / EN) | Evet | Evet |
| Site bilgileri (telefon, WhatsApp, adres, saat, Instagram) | Evet | Evet |
| Ana sayfa banner metinleri, video, poster ve salon fotoğrafı | Evet | Evet |
| 3 Admin Bölmesini yönetme (Ekle / Onayla / Dondur / İşten Çıkar) | Evet | Hayır |
| İşlem kaydı (Audit Log) & kilitli Müdür cihazı bilgisi | Evet | Hayır |

- **Yeni cihazın bölme tutması:** Müdür boş bir bölmeye önceden admin ekleyebilir **veya** yeni bir cihaz doğrudan `Help → Yeni Cihaz` sekmesinden Ad + Kullanıcı adı + Şifre ile başvurabilir. Her iki durumda da Müdür paneline canlı **Onayla / Reddet** bildirimi düşer ve Müdürün Gmail'ine 6 haneli kod gider.
- **Kalıcı cihaz kilidi:** Onaylanan cihaz ilgili bölmeye kalıcı olarak bağlanır. Müdür **Geçici Dondur** veya **İşten Çıkar** diyene kadar bağlı kalır; başka cihaz aynı bölmeye giremez.
- **Geçici Dondur & İşten Çıkar:** Müdür dondurduğunda veya işten çıkardığında çalışanın ekranından birkaç saniye içinde otomatik çıkış yapılır. İşten çıkarma bölmeyi anında yeni bir cihaz için boşaltır ve çalışanın eklediği ürünler korunur.
- **Yanlış giriş koruması:** İlk 5 yanlış denemede **5 dakika**, sonraki her 5 yanlış denemede **15 dakika** kilit.

---

## 3. Linux Sunucuda (VPS — Ubuntu / Debian) Yayınlama

### 3.1 Dosyaları sunucuya yükleyin ve sanal ortam kurun
```bash
sudo apt update && sudo apt install -y python3 python3-venv nginx certbot python3-certbot-nginx
sudo mkdir -p /var/www/yagty-saher
sudo chown $USER:$USER /var/www/yagty-saher
# Proje dosyalarını /var/www/yagty-saher klasörüne kopyalayın (.env hariç, .env'i sunucuda oluşturun)

cd /var/www/yagty-saher
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 3.2 Sunucuda `.env` dosyasını hazırlayın
```bash
cp .env.example .env
chmod 600 .env
nano .env
```
Canlı sunucuda şu değerleri mutlaka ayarlayın:
```env
HOST=127.0.0.1
PORT=8000
COOKIE_SECURE=1
OPEN_BROWSER=0
FORWARDED_ALLOW_IPS=127.0.0.1
SITE_URL=https://alanadiniz.com
DEV_PRINT_CODES=0
SECRET_KEY=<python3 -c "import secrets; print(secrets.token_hex(32))" çıktısı>
SMTP_USER=...
SMTP_PASS=...
ADMIN_CODE_EMAIL=admin@example.com
GEMINI_API_KEY=...
```

Müdür hesabını sunucuda oluşturun:
```bash
.venv/bin/python manage.py create-director
.venv/bin/python manage.py status
```

> **Önemli (yerel `data/app.db` kopyalandıysa):** Mevcut bilgisayarınızdaki `data/app.db` dosyasını sunucuya taşıdıysanız, eski tarayıcı cihaz kilidi yeni alan adında girişinizi engeller. Sunucuda ilk iş olarak kilidi sıfırlayın:
> ```bash
> .venv/bin/python manage.py reset-director-device
> .venv/bin/python manage.py unlock
> ```

### 3.3 `systemd` servisi oluşturun (sunucu yeniden başlayınca otomatik açılır)
`/etc/systemd/system/yagty-saher.service`:
```ini
[Unit]
Description=Yagty Saher Lighting Showroom
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/var/www/yagty-saher
ExecStart=/var/www/yagty-saher/.venv/bin/uvicorn server:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

İzinleri verin ve servisi başlatın:
```bash
sudo chown -R www-data:www-data /var/www/yagty-saher
sudo chmod 600 /var/www/yagty-saher/.env
sudo systemctl daemon-reload
sudo systemctl enable --now yagty-saher
sudo systemctl status yagty-saher
```

### 3.4 Nginx + Ücretsiz HTTPS (Let's Encrypt)
`/etc/nginx/sites-available/yagty-saher`:
```nginx
server {
    listen 80;
    server_name alanadiniz.com www.alanadiniz.com;

    # Video ve 3D model yüklemeleri için 160 MB sınır
    client_max_body_size 160M;

    # Statik medya ve 3D dosyalarını doğrudan Nginx üzerinden servis et (Python CPU yükünü sıfırlar)
    location /uploads/ {
        alias /var/www/yagty-saher/uploads/;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    location /assets/fonts/ {
        alias /var/www/yagty-saher/assets/fonts/;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    location /assets/ {
        alias /var/www/yagty-saher/assets/;
        expires 7d;
        add_header Cache-Control "public";
    }
    location /OPTIMIZED/ {
        alias /var/www/yagty-saher/OPTIMIZED/;
        expires 7d;
        add_header Cache-Control "public";
    }
    location /models_3d_new/ {
        alias /var/www/yagty-saher/models_3d_new/;
        expires 7d;
        add_header Cache-Control "public";
    }

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
        proxy_send_timeout 180s;
    }
}
```

Etkinleştirin ve SSL sertifikası alın:
```bash
sudo ln -s /etc/nginx/sites-available/yagty-saher /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d alanadiniz.com -d www.alanadiniz.com
```

---

## 4. Bulut Platformlar (Render / Railway) İçin Notlar

- **Start Command:** `uvicorn server:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips=*`
- **Health Check Path:** `/api/health`
- **Ortam değişkenleri:** `COOKIE_SECURE=1`, `OPEN_BROWSER=0`, `FORWARDED_ALLOW_IPS=*`, `STORAGE_DIR=/var/data` (Render) veya `/data` (Railway), `RESEND_API_KEY` (Render ücretsiz katman SMTP portları 25/465/587'yi engellediği için HTTPS 443 üzerinden mail göndermek için **zorunlu**; alternatif olarak `BREVO_API_KEY`), `RESEND_FROM=Yagty Saher <onboarding@resend.dev>` (veya doğrulanmış alan adınız), `ADMIN_CODE_EMAIL`, `SECRET_KEY`, `GEMINI_API_KEY`, ayrıca ilk kurulumda terminal olmadan Müdür oluşturmak için `DIRECTOR_USERNAME`, `DIRECTOR_PASSWORD`, `DIRECTOR_DISPLAY_NAME`. Ücretli planda klasik SMTP kullanmak isterseniz `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS` de desteklenir.
- **Önemli (Kalıcı Disk / Volume):** Render ve Railway tek servise tek bir kalıcı disk bağlar. Diski `/var/data` (Render) veya `/data` (Railway) yoluna bağlayıp `STORAGE_DIR` değişkenini aynı yola ayarladığınızda hem SQLite veritabanı (`data/app.db`) hem de yüklenen dosyalar (`uploads/`) yeniden dağıtımlarda korunur. SQLite kullandığı için tek worker (`--workers 1`, varsayılan) kullanın.

---

## 5. Terminal Komutları (`manage.py`) ve Yedekleme

| Komut | Açıklama |
|---|---|
| `python manage.py create-director` | İlk Müdür hesabını oluşturur (varsa şifresini sıfırlar) |
| `python manage.py reset-director-device` | Kilitli Müdür cihazını sıfırlar (yeni bilgisayar/tarayıcı için) |
| `python manage.py list-slots` | Kilitli Müdür cihazını, 3 Admin bölmesini ve bekleyen onayları gösterir |
| `python manage.py fire-slot <1\|2\|3>` | Belirtilen Admin bölmesini terminalden işten çıkarıp boşaltır |
| `python manage.py reset-password <ad>` | Belirtilen kullanıcının şifresini sıfırlar ve oturumlarını kapatır |
| `python manage.py unlock [kullanıcı]` | 5/15 dk yanlış giriş kilidini anında kaldırır |
| `python manage.py list-users` | Müdür ve adminleri, aktif oturum sayılarını listeler |
| `python manage.py status` | Veritabanı, ürün, SMTP ve Gemini durumunu gösterir |
| `python manage.py test-mail` | `admin@example.com` (ayarlı `ADMIN_CODE_EMAIL`) adresine test e-postası gönderir |

**Yedekleme:** Sadece `data/app.db` dosyasını ve `uploads/` klasörünü düzenli yedeklemeniz yeterlidir.
