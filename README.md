# Trợ lý Lâm sàng & Dược lý Y khoa (CDSS) — Dr Xuân Hạnh

> 🌐 **Truy cập trực tuyến (GitHub Pages):** https://nguyenxuanhanhdr.github.io/tro-ly-lam-sang-cdss/

Ứng dụng Web đa nền tảng (PWA) gọn nhẹ (6 file tĩnh) hỗ trợ bác sĩ, dược sĩ và nhân viên y tế:

- **Tab 1 — Hội chẩn Ca bệnh đa chuyên khoa:** Hỗ trợ dữ liệu kết hợp (Lâm sàng + Cận lâm sàng), trường hợp chỉ có Cận lâm sàng (**Phễu biện luận ngược 3 tầng** + tương tác bước 2) và **dán (`Ctrl+V`) / kéo thả / chụp ảnh trực tiếp** phiếu xét nghiệm, kết quả CĐHA, đơn thuốc, vỉ hộp thuốc (tối đa 4 ảnh, tự động nén tối ưu cho di động).
- **Tab 2 — Tra cứu nhanh Thuốc & Bệnh lý:** Chuẩn hóa tên hoạt chất gốc (INN) kèm ví dụ biệt dược phổ biến tại Việt Nam, lọc cảnh báo người cao tuổi (`>65t`), suy thận, suy gan; hỗ trợ **dán / chụp ảnh vỉ hộp thuốc hoặc đơn thuốc** để nhận diện hoạt chất và kiểm tra tương tác thuốc trong đơn.
- **Tốc độ phản hồi siêu nhanh (Streaming SSE):** Tối ưu `thinkingConfig` và hiển thị kết quả trực tiếp từng dòng chỉ sau vài giây, kèm đồng hồ đo thời gian thực và nút **Dừng**.
- **Tự động cập nhật tiến bộ Y Dược & Tiêu chuẩn chẩn đoán mới (VN & Quốc tế):** Tích hợp Google Search Grounding trực tiếp trên Gemini API để đối chiếu hướng dẫn mới nhất từ Bộ Y tế Việt Nam, Dược thư Quốc gia VN, WHO, ESC, ADA, GOLD, GINA, KDIGO, AHA/ACC, NCCN và hiển thị nguồn tham khảo bấm mở trực tiếp.
- **Tab 3 — Công cụ Tính toán Lâm sàng (Offline):** Tính eGFR (CKD-EPI 2021), BMI & cân nặng lý tưởng chuẩn Châu Á (IDI & WPRO), tính liều dùng theo cân nặng và quy đổi 2 chiều đơn vị xét nghiệm (Glucose, Creatinin, Cholesterol, Triglycerid).

## Bảo mật API Key
Ứng dụng sử dụng cơ chế **BYOK (Bring Your Own Key)** — mã Gemini API Key được lưu cục bộ 100% trên trình duyệt từng người dùng (`localStorage`), không gắn cứng vào mã nguồn, an toàn tuyệt đối khi chia sẻ công khai.

## Cách cài đặt như App trên Điện thoại (PWA)
- **iPhone (Safari):** Mở đường link trên Safari → bấm nút **Chia sẻ** → chọn **Thêm vào MH chính**.
- **Android (Chrome):** Mở đường link trên Chrome → bấm menu `⋮` → chọn **Thêm vào màn hình chính** / **Cài đặt ứng dụng**.

---
*Công cụ hỗ trợ tham khảo chuyên môn dành cho nhân viên y tế. Quyết định lâm sàng cuối cùng thuộc về bác sĩ điều trị trực tiếp trên người bệnh.*
