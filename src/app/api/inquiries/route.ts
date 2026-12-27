import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

export const dynamic = 'force-dynamic';

interface InquiryPayload {
  storeName?: string;
  ownerName?: string;
  phone?: string;
  region?: string;
  category?: string;
  inquiry?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as InquiryPayload;
    const storeName = (body.storeName || '').trim();
    const ownerName = (body.ownerName || '').trim();
    const phone = (body.phone || '').trim();
    const region = (body.region || '').trim() || '미선택';
    const category = (body.category || '').trim() || '미선택';
    const inquiry = (body.inquiry || '').trim();

    if (!storeName || !phone) {
      return NextResponse.json(
        { ok: false, error: '매장 상호명과 휴대폰 번호를 입력해 주세요.' },
        { status: 400 }
      );
    }

    const host = process.env.EMAIL_SMTP_HOST || 'smtp.gmail.com';
    const port = Number(process.env.EMAIL_SMTP_PORT || '587');
    const user = process.env.EMAIL_SMTP_USER || '';
    const pass = process.env.EMAIL_SMTP_PASS || '';
    const from = process.env.EMAIL_FROM || user || 'love4e794e@gmail.com';
    const to = process.env.INQUIRY_NOTIFY_EMAIL || 'love4e794e@gmail.com';

    if (!user || !pass) {
      console.error('[inquiries API] EMAIL_SMTP_USER 또는 EMAIL_SMTP_PASS 환경변수가 설정되지 않았습니다.');
      return NextResponse.json(
        {
          ok: false,
          error: '메일 발송 서버 설정이 완료되지 않았습니다. 대표 직통 번호(010-6721-1156)로 연락 부탁드립니다.',
        },
        { status: 500 }
      );
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user,
        pass,
      },
    });

    const submittedAt = new Date().toLocaleString('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const subject = `[리웨이브온 무료 체험 신청] ${storeName} (${region})`;

    const textBody = [
      '리웨이브온 공식 홈페이지에서 30일 무료 체험 및 방문 세팅 신청이 접수되었습니다.',
      '',
      `- 접수 시각: ${submittedAt}`,
      `- 매장 상호명: ${storeName}`,
      `- 대표자 성함: ${ownerName || '미입력'}`,
      `- 휴대폰 번호: ${phone}`,
      `- 매장 소재지: ${region}`,
      `- 운영 업종: ${category}`,
      `- 애로사항 / 방문 희망일:`,
      inquiry || '(내용 없음)',
    ].join('\n');

    const htmlBody = `
      <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #0f172a; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px; color: #34d399;">🌊 리웨이브온 30일 무료 체험 신청 접수</h2>
          <p style="margin: 6px 0 0; font-size: 12px; color: #94a3b8;">접수 시각: ${escapeHtml(submittedAt)}</p>
        </div>
        <div style="padding: 24px; background: #ffffff; color: #1e293b;">
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; width: 130px; color: #475569;">매장 상호명</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700;">${escapeHtml(storeName)}</td>
            </tr>
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #475569;">대표자 성함</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9;">${escapeHtml(ownerName || '미입력')}</td>
            </tr>
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #475569;">휴대폰 번호</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #059669;">${escapeHtml(phone)}</td>
            </tr>
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #475569;">매장 소재지</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9;">${escapeHtml(region)}</td>
            </tr>
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9; font-weight: 700; color: #475569;">운영 업종</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #f1f5f9;">${escapeHtml(category)}</td>
            </tr>
          </table>
          <div style="margin-top: 16px; padding: 14px; background: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div style="font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 6px;">애로사항 / 방문 희망일</div>
            <div style="font-size: 14px; white-space: pre-wrap; line-height: 1.5;">${escapeHtml(inquiry || '(내용 없음)')}</div>
          </div>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: `"리웨이브온 입점알림" <${from}>`,
      to,
      subject,
      text: textBody,
      html: htmlBody,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[inquiries API] 신청 메일 발송 실패:', error);
    return NextResponse.json(
      {
        ok: false,
        error: '신청 접수 중 일시적인 오류가 발생했습니다. 대표 직통 번호(010-6721-1156)로 연락해 주세요.',
      },
      { status: 500 }
    );
  }
}
