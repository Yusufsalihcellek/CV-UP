// =========================================================
// 1. GEREKLİ KÜTÜPHANELERİ VE AYARLARI YÜKLE
// =========================================================

// .env dosyasındaki değişkenleri yükle (Ana klasördeki .env)
require('dotenv').config({ path: '../.env' }); 

const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const multer = require('multer'); // Multer'ı dahil et
const fs = require('fs'); // Dosya işlemlerini yönetmek için

const app = express();
const port = 5000;

// Gemini API Anahtarını .env'den alarak GoogleGenAI objesini oluştur
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }); 

// =========================================================
// 2. MULTER (DOSYA YÜKLEME) AYARLARI
// =========================================================

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/'); // Dosyalar uploads klasörüne kaydedilecek
  },
  filename: function (req, file, cb) {
    // Dosya adını benzersiz yap
    cb(null, 'cv_' + Date.now() + '-' + file.originalname);
  }
});

// Yalnızca PDF ve DOCX dosyalarına izin veren filtre
const fileFilter = (req, file, cb) => {
    if (file.mimetype === 'application/pdf' || 
        file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        cb(null, true); // İzin ver
    } else {
        cb(null, false); // İzin verme
        cb(new Error('Yalnızca PDF veya DOCX dosyaları kabul edilir.'));
    }
};

const upload = multer({ storage: storage, fileFilter: fileFilter });

// =========================================================
// YARDIMCI GEMINI DOSYA FONKSİYONLARI
// =========================================================

// Yüklenen dosyayı Google'a yükler
function fileToGenerativePart(path, mimeType) {
    // fs.readFileSync ve fs.unlinkSync (senkron/bloklayıcı) kullanımı test ve küçük projeler için uygundur.
    return {
        inlineData: {
            data: Buffer.from(fs.readFileSync(path)).toString("base64"),
            mimeType,
        },
    };
}

// Analiz bitince sunucudaki geçici dosyayı siler
function deleteLocalFile(path) {
    try {
        fs.unlinkSync(path); // Dosyayı sil
        console.log(`Geçici dosya silindi: ${path}`);
    } catch (error) {
        console.error(`Dosya silinirken hata oluştu: ${path}`, error);
    }
}
// =========================================================
// 3. MIDDLEWARE
// =========================================================

app.use(express.json());


// =========================================================
// 4. API ROTOLARI (ROUTES)
// =========================================================

// Ana Rota - API'nin çalışıp çalışmadığını test eder
app.get('/', (req, res) => {
  res.send('Hello CV-UP Backend! API çalışıyor ve Gemini/Multer hazır.');
});

// =========================================================
// 4. API ROTOLARI (ROUTES)
// =========================================================

// Ana Rota (Zaten Var Olmalı):
app.get('/', (req, res) => {
  res.send('Hello CV-UP Backend! API çalışıyor ve Gemini/Multer hazır.');
});

// YENİ EKLENECEK TEST ROTASI BURAYA GELSİN:
app.get('/api/ai-test', async (req, res) => {
    try {
        const prompt = "Bana kısaca, neden CV-UP projesi gibi bir şeye ihtiyacımız olduğunu açıkla.";
        
        // ai objesi yukarıda tanımlı
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        res.json({
            success: true,
            message: response.text
        });

    } catch (error) {
        // Bu, API anahtarının yanlış olduğunu veya bir kota sorunu olduğunu gösterir
        console.error("Gemini API Test Hatası:", error.message);
        res.status(500).json({ success: false, message: "AI testi başarısız oldu. API anahtarınızı kontrol edin." });
    }
});

// Yeni: CV Yükleme ve Analiz Rotası (Şimdi Analiz Ediyor)
app.post('/api/analyze-cv', upload.single('cvFile'), async (req, res) => {
    
    // Yükleme sırasında bir hata oluşup oluşmadığını kontrol et
    if (req.fileValidationError) {
        return res.status(400).json({ success: false, message: req.fileValidationError.message });
    }

    // Dosyanın yüklenip yüklenmediğini kontrol et
    if (!req.file) {
        return res.status(400).json({ 
            success: false, 
            message: "Lütfen analiz edilecek bir CV dosyası yükleyin." 
        });
    }

    const filePath = req.file.path; // Dosya yolu
    const mimeType = req.file.mimetype; // Dosya türü

    try {
        // 1. Dosyayı Gemini'nin anlayacağı formata çevir
        const cvPart = fileToGenerativePart(filePath, mimeType);

        // 2. Gemini'ye gönderilecek istem (Prompt)
        const prompt = `Sen bir AI Kariyer Asistanısın (CV-UP). Bu CV'yi analiz et ve çıktıyı 3 ana bölümde, Türkçe ve detaylı olarak ver: 
        1. **Güçlü Yönler:** CV'deki en etkileyici beceriler, deneyimler ve başarılar (Maksimum 3 madde).
        2. **Geliştirilebilecek Alanlar:** CV'nin zayıf olduğu, eksik bilgi içeren veya net olmayan kısımlar (Maksimum 3 madde).
        3. **Önerilen Öğrenme Yolu:** Geliştirilebilecek alanlara göre, kişinin kariyer hedeflerine ulaşması için atması gereken 3 temel öğrenme/gelişim adımı ve her adım için 1-2 anahtar konu başlığı öner.`;

        // 3. Analiz İsteğini Gönder
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [cvPart, prompt], // Dosyayı ve istemi birlikte gönder
        });

        // 4. Geçici dosyayı sunucudan sil
        deleteLocalFile(filePath);

        // 5. Sonucu Frontend'e döndür
        res.json({
            success: true,
            message: "CV Analizi Başarılı.",
            analysisResult: response.text, // Gemini'den gelen analizi gönder
        });
        
    } catch (error) {
        console.error("Gemini Analiz Hatası veya Dosya İşleme Hatası:", error);
        
        // Hata durumunda da dosyayı silmeyi dene
        deleteLocalFile(filePath); 

        res.status(500).json({ 
            success: false, 
            message: "CV analizi sırasında bir hata oluştu. Lütfen geçerli bir dosya yüklediğinizden ve API anahtarınızın çalıştığından emin olun." 
        });
    }
});

app.listen(port, () => {
  console.log(`CV-UP Backend ${port} portunda çalışıyor.`);
  console.log(`Test için: http://localhost:${port}/`);
});