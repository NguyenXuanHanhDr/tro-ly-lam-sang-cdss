// Khởi tạo ứng dụng & PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let lastCaseContext = '';
let lastRawMarkdown = '';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

document.addEventListener('DOMContentLoaded', () => {
  updateApiBadge();
  renderSavedCases();
});

// Quản lý API Key
function updateApiBadge() {
  const key = localStorage.getItem('cdss_gemini_api_key');
  const badge = document.getElementById('apiStatusBadge');
  if (key && key.trim().length > 10) {
    badge.textContent = '✓ Đã kết nối API';
    badge.className = 'text-xs px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40';
  } else {
    badge.textContent = 'Chưa có API Key';
    badge.className = 'text-xs px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40';
  }
}

function openApiModal() {
  document.getElementById('apiKeyInput').value = localStorage.getItem('cdss_gemini_api_key') || '';
  document.getElementById('modelSelect').value = localStorage.getItem('cdss_gemini_model') || 'gemini-2.5-flash';
  const modal = document.getElementById('apiModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeApiModal() {
  const modal = document.getElementById('apiModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function saveApiSettings() {
  const key = document.getElementById('apiKeyInput').value.trim();
  const model = document.getElementById('modelSelect').value;
  if (!key) {
    alert('Vui lòng nhập mã Gemini API Key!');
    return;
  }
  localStorage.setItem('cdss_gemini_api_key', key);
  localStorage.setItem('cdss_gemini_model', model);
  updateApiBadge();
  closeApiModal();
}

// Chuyển Tab
function switchTab(tabName) {
  document.querySelectorAll('.tab-section').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.remove('border-teal-400', 'text-white');
    btn.classList.add('border-transparent', 'text-sky-200');
  });
  const activeBtn = document.getElementById(`tabBtn-${tabName}`);
  activeBtn.classList.remove('border-transparent', 'text-sky-200');
  activeBtn.classList.add('border-teal-400', 'text-white');
}

// Ca bệnh mẫu
function loadDemoCase(num) {
  document.getElementById('followUpInput').value = '';
  if (num === 1) {
    document.getElementById('ptAge').value = 68;
    document.getElementById('ptGender').value = 'Nam';
    document.getElementById('ptWeight').value = 64;
    document.getElementById('ptHistory').value = 'Tăng huyết áp 12 năm, nhồi máu cơ tim cũ đã đặt stent 3 năm trước.';
    document.getElementById('ptSymptoms').value = 'Khó thở khi gắng sức tăng dần 2 tuần nay, phải kê cao gối khi ngủ, ho khan về đêm, phù mềm 2 cổ chân về chiều.';
    document.getElementById('ptLabs').value = 'X-quang tim phổi: Bóng tim to (chỉ số tim/ngực 0.6), tái phân bố tuần hoàn phổi. NT-proBNP: 2150 pg/mL. Creatinin: 118 µmol/L.';
  } else if (num === 2) {
    document.getElementById('ptAge').value = '';
    document.getElementById('ptGender').value = 'Nam';
    document.getElementById('ptWeight').value = '';
    document.getElementById('ptHistory').value = '';
    document.getElementById('ptSymptoms').value = '';
    document.getElementById('ptLabs').value = 'X-quang phổi thẳng: Mờ đồng nhất đáy phổi phải, tù góc sườn hoành phải, đường cong Damoiseau.';
  } else if (num === 3) {
    document.getElementById('ptAge').value = '';
    document.getElementById('ptGender').value = 'Nam';
    document.getElementById('ptWeight').value = '';
    document.getElementById('ptHistory').value = '';
    document.getElementById('ptSymptoms').value = '';
    document.getElementById('ptLabs').value = 'Siêu âm ổ bụng: Nhu mô gan thô, bờ không đều, tĩnh mạch cửa giãn 14mm, lách to độ II, ít dịch tự do ổ bụng.';
  }
}

function clearConsultForm() {
  ['ptAge', 'ptWeight', 'ptHistory', 'ptSymptoms', 'ptLabs', 'followUpInput'].forEach((id) => {
    document.getElementById(id).value = '';
  });
  document.getElementById('followUpBox').classList.add('hidden');
  document.getElementById('consultActions').classList.add('hidden');
}

// Hàm gọi Gemini API
async function callGeminiAPI(systemPrompt, userPrompt) {
  const apiKey = localStorage.getItem('cdss_gemini_api_key');
  const model = localStorage.getItem('cdss_gemini_model') || 'gemini-2.5-flash';

  if (!apiKey) {
    openApiModal();
    throw new Error('Bạn chưa nhập Gemini API Key. Vui lòng cài đặt API Key để sử dụng.');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.25 }
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `Lỗi kết nối API (${response.status}). Kiểm tra lại API Key hoặc mạng.`);
  }

  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || 'Không nhận được phản hồi từ AI.';
}

// Phân tích Ca bệnh (Tab 1)
async function analyzeCase(additionalSymptoms = '') {
  const age = document.getElementById('ptAge').value.trim();
  const gender = document.getElementById('ptGender').value;
  const weight = document.getElementById('ptWeight').value.trim();
  const history = document.getElementById('ptHistory').value.trim();
  const symptoms = document.getElementById('ptSymptoms').value.trim();
  const labs = document.getElementById('ptLabs').value.trim();

  if (!symptoms && !labs) {
    alert('Vui lòng nhập ít nhất Triệu chứng lâm sàng hoặc Kết quả Cận lâm sàng!');
    return;
  }

  const isOnlyParaClinical = !symptoms && !additionalSymptoms;

  const systemPrompt = `Bạn là Trợ lý Hỗ trợ Quyết định Lâm sàng (CDSS) chuyên sâu dành cho Bác sĩ và Dược sĩ tại Việt Nam, tuân thủ phác đồ Bộ Y tế Việt Nam, Dược thư Quốc gia và các hiệp hội quốc tế (WHO, ESC, ADA, GOLD).
QUY TẮC TRÌNH BÀY THUỐC: Luôn lấy **Tên hoạt chất gốc (INN)** in đậm làm chính + *(Ví dụ biệt dược phổ biến tại VN)*, kèm nhóm dược lý, vai trò (First-line/Second-line), liều dùng chuẩn, chống chỉ định và cảnh báo tương tác thuốc. Cuối phần thuốc luôn có ghi chú: "Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."

${
  isOnlyParaClinical
    ? `NGƯỜI DÙNG CHỈ NHẬP CẬN LÂM SÀNG (CHƯA CÓ TRIỆU CHỨNG LÂM SÀNG). Bắt buộc xuất theo cấu trúc "PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG":
## Tầng 1: Nhóm nguyên nhân (Từ thường gặp đến ít gặp)
Phân loại rõ theo cơ chế bệnh sinh để bác sĩ không bỏ sót chẩn đoán (đặc biệt nguyên nhân ác tính/cấp cứu).
## Tầng 2: Gợi ý khai thác Lâm sàng & Xét nghiệm bổ sung
Liệt kê các câu hỏi bệnh sử then chốt, triệu chứng thực thể cần khám và cận lâm sàng cần làm thêm để phân tách các nhóm nguyên nhân trên.
## Tầng 3: 1–2 Hướng bệnh lý điển hình nhất tại Việt Nam & Phác đồ tham khảo ban đầu
Khoanh vùng 1–2 bệnh cảnh hay gặp nhất kèm gợi ý điều trị (Thuốc, Dinh dưỡng, Nghỉ ngơi & Vận động) và điều kiện áp dụng.`
    : `NGƯỜI DÙNG ĐÃ CUNG CẤP DỮ LIỆU LÂM SÀNG VÀ/HOẶC CẬN LÂM SÀNG. Xuất kết quả theo 4 mục chuẩn y khoa:
> **CẢNH BÁO ĐỎ (RED FLAGS):** (Nếu có dấu hiệu cấp cứu nguy hiểm tính mạng, ghi rõ ngay tại đây; nếu chưa thấy dấu hiệu cấp cứu, ghi "Chưa ghi nhận dấu hiệu cấp cứu tối cấp trên dữ liệu hiện tại, cần theo dõi sát diễn tiến").
## 1. Chẩn đoán Sơ bộ (A)
Nêu bệnh lý nghĩ tới nhiều nhất và giải thích sự tương hợp giữa triệu chứng, cơ địa và cận lâm sàng.
## 2. Chẩn đoán Phân biệt (B, C)
Liệt kê các bệnh lý dễ nhầm lẫn cùng tiêu chí / cận lâm sàng cần làm thêm để loại trừ.
## 3. Phác đồ Điều trị Toàn diện
### 3.1. Điều trị Dùng thuốc (Ưu tiên First-line & Thay thế Second-line)
Trình bày dạng bảng gồm: Hoạt chất & Biệt dược tham khảo | Nhóm & Vai trò | Liều dùng tham khảo | Chống chỉ định & Tương tác cần lưu ý.
### 3.2. Chế độ Dinh dưỡng Điều trị
Nêu rõ thực phẩm nên tăng cường và thực phẩm cần kiêng khem.
### 3.3. Chế độ Nghỉ ngơi & Vận động Phục hồi
Hướng dẫn tư thế sinh hoạt, mức độ vận động phù hợp giai đoạn bệnh.`
}`;

  const userPrompt = `Dữ liệu bệnh nhân:
- Tuổi: ${age || 'Chưa rõ'} | Giới: ${gender} | Cân nặng: ${weight ? weight + ' kg' : 'Chưa rõ'}
- Tiền sử bệnh nền & Dị ứng: ${history || 'Chưa ghi nhận'}
- Triệu chứng lâm sàng: ${symptoms || 'Không có (Chỉ có dữ liệu cận lâm sàng)'}
- Triệu chứng bổ sung vừa khai thác: ${additionalSymptoms || 'Không có'}
- Kết quả Cận lâm sàng (XN, X-quang, Siêu âm, MRI...): ${labs || 'Chưa có'}`;

  lastCaseContext = `${age ? age + 't ' : ''}${gender} - ${symptoms || additionalSymptoms || labs}`.slice(0, 65);

  const btn = document.getElementById('btnAnalyze');
  btn.disabled = true;
  document.getElementById('consultLoading').classList.remove('hidden');
  document.getElementById('consultResult').classList.add('hidden');
  document.getElementById('consultActions').classList.add('hidden');
  document.getElementById('followUpBox').classList.add('hidden');

  try {
    const markdownText = await callGeminiAPI(systemPrompt, userPrompt);
    lastRawMarkdown = markdownText;
    document.getElementById('consultResult').innerHTML = marked.parse(markdownText);
    document.getElementById('consultActions').classList.remove('hidden');
    if (isOnlyParaClinical) {
      document.getElementById('followUpBox').classList.remove('hidden');
    }
  } catch (err) {
    document.getElementById('consultResult').innerHTML = `<div class="p-4 bg-red-50 border border-red-300 text-red-800 rounded-xl font-medium">⚠️ ${escapeHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    document.getElementById('consultLoading').classList.add('hidden');
    document.getElementById('consultResult').classList.remove('hidden');
  }
}

function refineCaseWithFollowUp() {
  const extra = document.getElementById('followUpInput').value.trim();
  if (!extra) {
    alert('Vui lòng nhập triệu chứng vừa khai thác được!');
    return;
  }
  const existingSymptoms = document.getElementById('ptSymptoms').value.trim();
  document.getElementById('ptSymptoms').value = existingSymptoms ? `${existingSymptoms}\n${extra}` : extra;
  document.getElementById('followUpInput').value = '';
  analyzeCase(extra);
}

function printConsultResult() {
  const meta = document.getElementById('printMeta');
  if (meta) {
    meta.textContent = `Ca bệnh: ${lastCaseContext || 'Hội chẩn lâm sàng'} | Thời gian in: ${new Date().toLocaleString('vi-VN')}`;
  }
  window.print();
}

// Lưu & Quản lý lịch sử ca bệnh
function saveCurrentCase() {
  if (!lastRawMarkdown) return;
  const saved = JSON.parse(localStorage.getItem('cdss_saved_cases') || '[]');
  saved.unshift({
    id: Date.now(),
    title: lastCaseContext || 'Ca hội chẩn',
    date: new Date().toLocaleString('vi-VN'),
    content: lastRawMarkdown
  });
  localStorage.setItem('cdss_saved_cases', JSON.stringify(saved.slice(0, 30)));
  renderSavedCases();
  alert('Đã lưu ca bệnh vào trình duyệt!');
}

function renderSavedCases() {
  const container = document.getElementById('savedCasesList');
  const saved = JSON.parse(localStorage.getItem('cdss_saved_cases') || '[]');
  if (!saved.length) {
    container.innerHTML = '<p class="italic text-slate-400">Chưa có ca bệnh nào được lưu.</p>';
    return;
  }
  container.innerHTML = saved
    .map(
      (item) => `
    <div class="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-between gap-2">
      <div onclick="loadSavedCase(${item.id})" class="cursor-pointer flex-1 min-w-0">
        <p class="font-semibold text-slate-800 truncate">${escapeHtml(item.title)}</p>
        <p class="text-xs text-slate-400">${escapeHtml(item.date)}</p>
      </div>
      <button onclick="deleteSavedCase(${item.id})" class="text-xs text-red-500 hover:text-red-700 px-1.5 cursor-pointer">Xóa</button>
    </div>`
    )
    .join('');
}

function loadSavedCase(id) {
  const saved = JSON.parse(localStorage.getItem('cdss_saved_cases') || '[]');
  const found = saved.find((c) => c.id === id);
  if (found) {
    lastCaseContext = found.title;
    lastRawMarkdown = found.content;
    document.getElementById('consultResult').innerHTML = marked.parse(found.content);
    document.getElementById('consultActions').classList.remove('hidden');
  }
}

function deleteSavedCase(id) {
  const saved = JSON.parse(localStorage.getItem('cdss_saved_cases') || '[]').filter((c) => c.id !== id);
  localStorage.setItem('cdss_saved_cases', JSON.stringify(saved));
  renderSavedCases();
}

function copyResultText() {
  if (!lastRawMarkdown) return;
  navigator.clipboard.writeText(lastRawMarkdown).then(() => alert('Đã sao chép nội dung phiếu hội chẩn!'));
}

// TAB 2: Tra cứu Thuốc & Bệnh đơn lẻ
function toggleDrugFilters() {
  const type = document.querySelector('input[name="lookupType"]:checked').value;
  document.getElementById('drugSpecialFilters').classList.toggle('hidden', type !== 'drug');
}

async function executeLookup() {
  const query = document.getElementById('lookupQuery').value.trim();
  if (!query) {
    alert('Vui lòng nhập tên thuốc hoặc tên bệnh cần tra cứu!');
    return;
  }
  const type = document.querySelector('input[name="lookupType"]:checked').value;
  const highlights = [];
  if (document.getElementById('filterElderly').checked) highlights.push('Người cao tuổi (>65 tuổi)');
  if (document.getElementById('filterRenal').checked) highlights.push('Bệnh nhân Suy thận (hiệu chỉnh theo eGFR/CrCl)');
  if (document.getElementById('filterHepatic').checked) highlights.push('Bệnh nhân Suy gan');

  const systemPrompt =
    type === 'drug'
      ? `Bạn là Dược sĩ Lâm sàng & Bác sĩ chuyên khoa. Hãy cung cấp thông tin chuẩn Dược thư Quốc gia Việt Nam cho thuốc được hỏi theo đúng 6 mục sau:
## 1. Hoạt chất gốc (INN) & Biệt dược tham khảo
In đậm **Tên hoạt chất gốc** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*.
## 2. Nhóm dược lý & Cơ chế tác dụng
## 3. Vai trò lâm sàng & Chỉ định chính
## 4. Liều dùng tham khảo (Người lớn chuẩn, đường dùng, thời điểm uống)
## 5. Chống chỉ định & Thận trọng đặc biệt
${highlights.length ? `**LƯU Ý ĐẶC BIỆT: Hãy bôi đậm và phân tích kỹ hiệu chỉnh liều / thận trọng cho nhóm: ${highlights.join(', ')}.**` : ''}
## 6. Tương tác thuốc cần cảnh báo
Cuối cùng ghi chú: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`
      : `Bạn là Bác sĩ Chuyên khoa. Hãy tóm tắt chuẩn mực Tiêu chuẩn Chẩn đoán và Phác đồ Điều trị bệnh lý được hỏi theo hướng dẫn Bộ Y tế Việt Nam và WHO/Hiệp hội chuyên khoa quốc tế (gồm: Đại cương & Nguyên nhân, Triệu chứng & Cận lâm sàng chẩn đoán, Phác đồ thuốc ưu tiên hoạt chất gốc + ví dụ biệt dược VN, Dinh dưỡng & Sinh hoạt).`;

  const btn = document.getElementById('btnLookup');
  btn.disabled = true;
  document.getElementById('lookupLoading').classList.remove('hidden');
  document.getElementById('lookupResultBox').classList.add('hidden');

  try {
    const res = await callGeminiAPI(systemPrompt, `Tra cứu: ${query}`);
    document.getElementById('lookupResult').innerHTML = marked.parse(res);
    document.getElementById('lookupResultBox').classList.remove('hidden');
  } catch (err) {
    document.getElementById('lookupResult').innerHTML = `<div class="p-4 bg-red-50 border border-red-300 text-red-800 rounded-xl">⚠️ ${escapeHtml(err.message)}</div>`;
    document.getElementById('lookupResultBox').classList.remove('hidden');
  } finally {
    btn.disabled = false;
    document.getElementById('lookupLoading').classList.add('hidden');
  }
}

// TAB 3: Công cụ Tính toán Lâm sàng (Offline)
function calcEGFR() {
  const age = parseFloat(document.getElementById('egfrAge').value);
  const gender = document.getElementById('egfrGender').value;
  let creat = parseFloat(document.getElementById('egfrCreat').value);
  const unit = document.getElementById('egfrUnit').value;

  if (!age || !creat || age <= 0 || creat <= 0) {
    alert('Vui lòng nhập đầy đủ Tuổi và Creatinin hợp lệ!');
    return;
  }

  if (unit === 'umol') creat = creat / 88.4; // đổi µmol/L sang mg/dL

  // Công thức CKD-EPI 2021 (Race-free)
  const kappa = gender === 'female' ? 0.7 : 0.9;
  const alpha = gender === 'female' ? -0.241 : -0.302;
  const genderFactor = gender === 'female' ? 1.012 : 1.0;

  const minRatio = Math.min(creat / kappa, 1);
  const maxRatio = Math.max(creat / kappa, 1);

  const egfr = 142 * Math.pow(minRatio, alpha) * Math.pow(maxRatio, -1.2) * Math.pow(0.9938, age) * genderFactor;
  const val = egfr.toFixed(1);

  let stage = '';
  let color = 'text-emerald-700';
  if (egfr >= 90) {
    stage = 'G1 — Bình thường hoặc cao (≥ 90)';
  } else if (egfr >= 60) {
    stage = 'G2 — Giảm nhẹ (60–89)';
    color = 'text-teal-700';
  } else if (egfr >= 45) {
    stage = 'G3a — Giảm nhẹ đến trung bình (45–59)';
    color = 'text-amber-700';
  } else if (egfr >= 30) {
    stage = 'G3b — Giảm trung bình đến nặng (30–44)';
    color = 'text-orange-700';
  } else if (egfr >= 15) {
    stage = 'G4 — Giảm nặng (15–29)';
    color = 'text-red-700';
  } else {
    stage = 'G5 — Suy thận giai đoạn cuối (< 15)';
    color = 'text-red-800 font-bold';
  }

  const out = document.getElementById('egfrOutput');
  out.classList.remove('hidden');
  out.innerHTML = `<p class="text-lg font-bold ${color}">eGFR = ${val} mL/phút/1.73m²</p><p class="text-sm mt-1">Phân độ CKD: <strong>${stage}</strong></p>`;
}

function calcBMI() {
  const h = parseFloat(document.getElementById('bmiHeight').value) / 100;
  const w = parseFloat(document.getElementById('bmiWeight').value);
  if (!h || !w || h <= 0 || w <= 0) {
    alert('Vui lòng nhập Chiều cao và Cân nặng hợp lệ!');
    return;
  }
  const bmi = w / (h * h);
  const idealMin = (18.5 * h * h).toFixed(1);
  const idealMax = (22.9 * h * h).toFixed(1);

  let status = '';
  if (bmi < 18.5) status = 'Thiếu cân (< 18.5)';
  else if (bmi < 23) status = 'Bình thường (18.5 – 22.9)';
  else if (bmi < 25) status = 'Thừa cân / Tiền béo phì (23.0 – 24.9)';
  else if (bmi < 30) status = 'Béo phì độ I (25.0 – 29.9)';
  else status = 'Béo phì độ II (≥ 30.0)';

  const out = document.getElementById('bmiOutput');
  out.classList.remove('hidden');
  out.innerHTML = `<p class="text-lg font-bold text-[#0F4C81]">BMI = ${bmi.toFixed(1)} kg/m² — ${status}</p>
    <p class="text-sm text-slate-600 mt-1">Khoảng cân nặng lý tưởng (Châu Á): <strong>${idealMin} – ${idealMax} kg</strong></p>`;
}

function calcDose() {
  const mgKg = parseFloat(document.getElementById('doseMgKg').value);
  const w = parseFloat(document.getElementById('doseWeight').value);
  const freq = parseInt(document.getElementById('doseFreq').value, 10) || 1;
  if (!mgKg || !w || mgKg <= 0 || w <= 0 || freq < 1) {
    alert('Vui lòng nhập liều, cân nặng và số lần/ngày hợp lệ!');
    return;
  }
  const total = mgKg * w;
  const perDose = total / freq;
  const out = document.getElementById('doseOutput');
  out.classList.remove('hidden');
  out.innerHTML = `<p class="font-bold text-teal-800 text-lg">Tổng liều 24h: ${total.toFixed(1)} mg/ngày</p>
    <p class="text-sm mt-1">Chia <strong>${freq} lần/ngày</strong> ➔ Mỗi lần: <strong>${perDose.toFixed(1)} mg</strong></p>`;
}

function convertLabUnit() {
  const type = document.getElementById('convType').value;
  const val = parseFloat(document.getElementById('convVal').value);
  if (isNaN(val) || val < 0) {
    alert('Vui lòng nhập giá trị cần quy đổi hợp lệ!');
    return;
  }
  const converters = {
    glucose: {
      si: 'mmol/L',
      conv: 'mg/dL',
      siToConv: (v) => v * 18.016,
      convToSi: (v) => v / 18.016
    },
    creatinine: {
      si: 'µmol/L',
      conv: 'mg/dL',
      siToConv: (v) => v / 88.4,
      convToSi: (v) => v * 88.4
    },
    cholesterol: {
      si: 'mmol/L',
      conv: 'mg/dL',
      siToConv: (v) => v * 38.67,
      convToSi: (v) => v / 38.67
    },
    triglyceride: {
      si: 'mmol/L',
      conv: 'mg/dL',
      siToConv: (v) => v * 88.57,
      convToSi: (v) => v / 88.57
    }
  };
  const cfg = converters[type];
  const toConv = cfg.siToConv(val).toFixed(2);
  const toSi = cfg.convToSi(val).toFixed(2);

  const out = document.getElementById('convOutput');
  out.classList.remove('hidden');
  out.innerHTML = `<p class="text-sm">• Nếu nhập <strong>${val} ${cfg.si}</strong> = <strong>${toConv} ${cfg.conv}</strong></p>
    <p class="text-sm mt-1">• Nếu nhập <strong>${val} ${cfg.conv}</strong> = <strong>${toSi} ${cfg.si}</strong></p>`;
}
