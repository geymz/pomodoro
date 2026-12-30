import mongoose from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI as string;

if (!MONGODB_URI) {
    throw new Error("Lütfen .env.local dosyasına MONGODB_URI ekleyin.");
}

let cached = (global as any).mongoose || { conn: null, promise: null };

export const connectMongoDB = async () => {
    // Eğer zaten bağlıysa direkt önbellekteki (cached) bağlantıyı kullan
    if (cached.conn) return cached.conn;

    // Bağlı değilse yeni bağlantı oluştur
    if (!cached.promise) {
        cached.promise = mongoose.connect(MONGODB_URI).then((mongoose) => {
            console.log("✅ MongoDB'ye bağlandın!"); // Başarılı olursa burası çalışır
            return mongoose;
        }).catch((err) => {
            console.error("❌ MongoDB bağlantı hatası:", err); // Hata olursa burası çalışır
            throw err;
        });
    }

    cached.conn = await cached.promise;
    return cached.conn;
};