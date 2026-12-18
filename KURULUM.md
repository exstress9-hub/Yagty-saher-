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
- **Kodların gideceği adres:** `ADMIN_CODE_EMAIL=dessur0777@gmail.com` (varsayılan olarak ayarlıdır).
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

### Adım 5 — Bu cihazı kalıcı Müdür cihazı yapın
1. Sitenin en altındaki (footer) **`Help`** bağlantısına tıklayın.
2. Kullanıcı adı + şifrenizi girin ve **"Bu enjamy hemişelik Müdür enjamy et"** kutusunu işaretleyin.
3. `dessur0777@gmail.com` adresine gelen 6 haneli kodu girin.
4. Artık bu tarayıcı/cihaz kalıcı Müdür cihazı olarak tanımlıdır (oturum her ziyarette otomatik yenilenir ve çıkış yapsanız bile bu cihazda tekrar kod istemez). Panel içindeki **Hasap we Enjamlar** sekmesinden de cihazlarınızı görüp yönetebilirsiniz.

---

## 2. Güvenlik ve Roller Özeti

| Özellik | Müdür (1 kişi) | Admin (en fazla 3 kişi) |
|---|---|---|
| Ürün ekle / düzenle / sil / stok / fotoğraf / 3D `.glb` | Evet | Evet |
| AI çeviri (TM → RU / EN) | Evet | Evet |
| Site bilgileri (telefon, WhatsApp, adres, saat, Instagram) | Evet | Hayır |
| Ana sayfa banner metinleri, video ve salon fotoğrafı | Evet | Hayır |
| Admin ekleme / dondurma / oturum kapatma / silme | Evet | Hayır |
| İşlem kaydı (Audit Log) & kalıcı cihazlar | Evet | Hayır |

- **Yanlış giriş koruması:** İlk 5 yanlış denemede **5 dakika**, sonraki her 5 yanlış denemede **15 dakika** kilit.
- **Oturum süresi:** "7 gün hatırla" işaretlenmezse tarayıcı kapanınca biter; işaretlenirse 7 gün; Müdürün kalıcı cihazında her ziyarette yenilenen uzun süreli oturum.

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
SECRET_KEY=<python3 -c "import secrets; print(secrets.token_hex(32))" çıktısı>
SMTP_USER=...
SMTP_PASS=...
ADMIN_CODE_EMAIL=dessur0777@gmail.com
GEMINI_API_KEY=...
```

Müdür hesabını sunucuda oluşturun:
```bash
.venv/bin/python manage.py create-director
.venv/bin/python manage.py status
```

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

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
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
- **Ortam değişkenleri:** `COOKIE_SECURE=1`, `OPEN_BROWSER=0`, `SMTP_USER`, `SMTP_PASS`, `ADMIN_CODE_EMAIL`, `SECRET_KEY`, `GEMINI_API_KEY`.
- **Önemli:** Veritabanı (`data/app.db`) ve yüklenen dosyaların (`uploads/`) yeniden dağıtımlarda silinmemesi için platformda kalıcı disk (**Persistent Disk / Volume**) bağlayın.

---

## 5. Terminal Komutları (`manage.py`) ve Yedekleme

| Komut | Açıklama |
|---|---|
| `python manage.py create-director` | İlk Müdür hesabını oluşturur (varsa şifresini sıfırlar) |
| `python manage.py reset-password <ad>` | Belirtilen kullanıcının şifresini sıfırlar ve oturumlarını kapatır |
| `python manage.py unlock [kullanıcı]` | 5/15 dk yanlış giriş kilidini anında kaldırır |
| `python manage.py list-users` | Müdür ve adminleri, aktif oturum sayılarını listeler |
| `python manage.py status` | Veritabanı, ürün, SMTP ve Gemini durumunu gösterir |
| `python manage.py test-mail` | `dessur0777@gmail.com` adresine test e-postası gönderir |

**Yedekleme:** Sadece `data/app.db` dosyasını ve `uploads/` klasörünü düzenli yedeklemeniz yeterlidir.
