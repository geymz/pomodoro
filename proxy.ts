import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Fonksiyonun adını Next.js 16'nın istediği gibi "proxy" yaptık
export function proxy(request: NextRequest) {
    const path = request.nextUrl.pathname;

    // Çerezlerdeki (Cookies) token'ı kontrol et
    const token = request.cookies.get('token')?.value || '';

    // Eğer sayfa herkese açık değilse (örn: ana sayfa) ve token yoksa login'e gönder
    if (path === '/' && !token) {
        const login=new URL('/login',request.url);const invite=request.nextUrl.searchParams.get('roomInvite');if(invite&&/^[a-f0-9]{64}$/.test(invite))login.searchParams.set('roomInvite',invite);return NextResponse.redirect(login);
    }

    // Eğer token varsa ve login/register sayfalarına girmeye çalışıyorsa ana sayfaya yolla
    // Let users with expired or deleted-account cookies reach the login form.

    return NextResponse.next();
}

// Proxy'nin hangi sayfalarda çalışacağını belirliyoruz
export const config = {
    matcher: [
        '/',
        '/login'
    ]
};