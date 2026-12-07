// Khởi tạo ứng dụng & PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let lastCaseContext = '';
let lastRawMarkdown = '';
let activeTab = 'consult';

const MAX_IMAGES = { consult: 4, lookup: 3 };
const attachedImages = { consult: [], lookup: [] };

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
  initDropZone('consultDropZone', 'consult');
  initDropZone('lookupDropZone', 'lookup');
  initGlobalPasteHandler();
});

// Quản lý ảnh đính kèm (Dán Ctrl+V, Kéo thả, Chọn file, Chụp ảnh)
function initGlobalPasteHandler() {
  document.addEventListener('paste', (event) => {
    if (activeTab !== 'consult' && activeTab !== 'lookup') return;
    const items = event.clipboardData?.items;
    if (!items || !items.length) return;

    const imageFiles = [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      handleImageFiles(imageFiles, activeTab);
    }
  });
}

function initDropZone(zoneId, target) {
  const zone = document.getElementById(zoneId);
  if (!zone) return;

  ['dragenter', 'dragover'].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      zone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
    });
  });

  zone.addEventListener('drop', (e) => {
    const files = e.dataTransfer?.files;
    if (files && files.length) {
      handleImageFiles(files, target);
    }
  });
}

async function pasteImageFromClipboard(target) {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    alert('Trình duyệt hiện tại không hỗ trợ nút dán tự động.\nBác hãy bấm tổ hợp Ctrl + V trên bàn phím, hoặc bấm nút "Chọn ảnh" / "Chụp ảnh".');
    return;
  }
  try {
    const clipItems = await navigator.clipboard.read();
    const files = [];
    for (const item of clipItems) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        files.push(new File([blob], `anh-dan-${Date.now()}.png`, { type: imgType }));
      }
    }
    if (!files.length) {
      alert('Không tìm thấy hình ảnh trong bộ nhớ tạm (Clipboard). Hãy sao chép ảnh trước khi bấm Dán!');
      return;
    }
    await handleImageFiles(files, target);
  } catch (err) {
    alert('Không thể đọc bộ nhớ tạm do trình duyệt chưa cấp quyền. Bác hãy bấm tổ hợp Ctrl + V trực tiếp trên trang nhé!');
  }
}

function compressImageFile(file, maxDimension = 1600, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.onload = (e) => {
      const origDataUrl = e.target.result;
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const base64 = dataUrl.split(',')[1];
          resolve({
            mimeType: 'image/jpeg',
            base64,
            dataUrl,
            sizeKB: Math.round((base64.length * 3) / 4 / 1024)
          });
        } catch {
          const base64 = origDataUrl.split(',')[1];
          resolve({
            mimeType: file.type || 'image/jpeg',
            base64,
            dataUrl: origDataUrl,
            sizeKB: Math.round((base64.length * 3) / 4 / 1024)
          });
        }
      };
      img.onerror = () => reject(new Error('Định dạng ảnh không hợp lệ.'));
      img.src = origDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

async function handleImageFiles(fileList, target) {
  const max = MAX_IMAGES[target] || 3;
  const current = attachedImages[target];
  const validFiles = Array.from(fileList).filter((f) => f.type && f.type.startsWith('image/'));

  if (!validFiles.length) {
    alert('Vui lòng chọn đúng tệp hình ảnh (JPG, PNG, WebP...).');
    return;
  }

  const remaining = max - current.length;
  if (remaining <= 0) {
    alert(`Đã đạt giới hạn tối đa ${max} ảnh. Vui lòng xóa bớt ảnh cũ trước khi thêm mới.`);
    return;
  }

  const toProcess = validFiles.slice(0, remaining);
  if (validFiles.length > remaining) {
    alert(`Chỉ giữ lại ${remaining} ảnh đầu tiên (tối đa ${max} ảnh).`);
  }

  for (const file of toProcess) {
    try {
      const processed = await compressImageFile(file);
      current.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || `Ảnh ${current.length + 1}`,
        ...processed
      });
    } catch (err) {
      alert(`Không thể xử lý ảnh "${file.name}": ${err.message}`);
    }
  }
  renderImagePreviews(target);
}

function removeAttachedImage(target, id) {
  attachedImages[target] = attachedImages[target].filter((img) => img.id !== id);
  renderImagePreviews(target);
}

function clearAttachedImages(target) {
  attachedImages[target] = [];
  renderImagePreviews(target);
}

function renderImagePreviews(target) {
  const container = document.getElementById(`${target}ImagePreview`);
  if (!container) return;
  const list = attachedImages[target];
  if (!list.length) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  container.innerHTML =
    list
      .map(
        (img) => `
      <div class="img-thumb-card shadow-xs">
        <img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" />
        <button type="button" onclick="removeAttachedImage('${target}', '${img.id}')" title="Xóa ảnh này" class="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600/90 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center shadow cursor-pointer">×</button>
        <div class="px-1.5 py-1 text-[11px] text-slate-600 truncate bg-white">${escapeHtml(img.name)} (${img.sizeKB} KB)</div>
      </div>`
      )
      .join('') +
    (list.length > 1
      ? `<div class="col-span-full text-right">
          <button type="button" onclick="clearAttachedImages('${target}')" class="text-xs text-red-600 hover:underline cursor-pointer">Xóa tất cả ảnh (${list.length})</button>
        </div>`
      : '');
}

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
  activeTab = tabName;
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
  clearAttachedImages('consult');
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
  clearAttachedImages('consult');
  document.getElementById('followUpBox').classList.add('hidden');
  document.getElementById('consultActions').classList.add('hidden');
}

// Hàm gọi Gemini API (Hỗ trợ cả văn bản & hình ảnh đa phương thức)
async function callGeminiAPI(systemPrompt, userPrompt, images = []) {
  const apiKey = localStorage.getItem('cdss_gemini_api_key');
  const model = localStorage.getItem('cdss_gemini_model') || 'gemini-2.5-flash';

  if (!apiKey) {
    openApiModal();
    throw new Error('Bạn chưa nhập Gemini API Key. Vui lòng cài đặt API Key để sử dụng.');
  }

  const parts = [{ text: userPrompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64
      }
    });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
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
  const images = attachedImages.consult;

  if (!symptoms && !labs && !images.length) {
    alert('Vui lòng nhập Triệu chứng, Kết quả Cận lâm sàng hoặc đính kèm ít nhất 1 ảnh chụp phiếu XN / đơn thuốc!');
    return;
  }

  const isOnlyParaClinical = !symptoms && !additionalSymptoms;
  const imageInstruction = images.length
    ? `\nQUY TẮC ĐỌC ẢNH ĐÍNH KÈM (${images.length} ảnh):
- Trước tiên, tạo mục **## 0. Tóm tắt dữ liệu đọc từ ảnh đính kèm**: Trích xuất chính xác các chỉ số xét nghiệm bất thường (kèm giá trị tham chiếu nếu thấy), kết luận chẩn đoán hình ảnh, hoặc danh sách thuốc (tên biệt dược, hoạt chất gốc INN, hàm lượng, liều dùng) trên đơn thuốc / vỉ hộp thuốc.
- Nếu ảnh là đơn thuốc hoặc vỉ thuốc, hãy kiểm tra thêm nguy cơ **trùng lặp hoạt chất**, **tương tác thuốc quan trọng** và tính hợp lý với bệnh cảnh.
- Nếu chữ viết tay hoặc vùng ảnh nào bị mờ không chắc chắn, ghi rõ "(chữ mờ, cần bác sĩ đối chiếu lại)" — tuyệt đối không tự suy đoán sai số liệu.\n`
    : '';

  const systemPrompt = `Bạn là Trợ lý Hỗ trợ Quyết định Lâm sàng (CDSS) chuyên sâu dành cho Bác sĩ và Dược sĩ tại Việt Nam, tuân thủ phác đồ Bộ Y tế Việt Nam, Dược thư Quốc gia và các hiệp hội quốc tế (WHO, ESC, ADA, GOLD).
QUY TẮC TRÌNH BÀY THUỐC: Luôn lấy **Tên hoạt chất gốc (INN)** in đậm làm chính + *(Ví dụ biệt dược phổ biến tại VN)*, kèm nhóm dược lý, vai trò (First-line/Second-line), liều dùng chuẩn, chống chỉ định và cảnh báo tương tác thuốc. Cuối phần thuốc luôn có ghi chú: "Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."
${imageInstruction}
${
  isOnlyParaClinical
    ? `NGƯỜI DÙNG CHỈ NHẬP CẬN LÂM SÀNG / ẢNH CHỤP (CHƯA CÓ TRIỆU CHỨNG LÂM SÀNG). Bắt buộc xuất theo cấu trúc "PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG":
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
- Triệu chứng lâm sàng: ${symptoms || 'Không có (Chỉ có dữ liệu cận lâm sàng / ảnh đính kèm)'}
- Triệu chứng bổ sung vừa khai thác: ${additionalSymptoms || 'Không có'}
- Kết quả Cận lâm sàng nhập tay: ${labs || 'Không nhập tay'}
- Ảnh đính kèm: ${images.length ? `${images.length} ảnh chụp phiếu xét nghiệm / CĐHA / đơn thuốc / vỉ hộp thuốc đi kèm` : 'Không có'}`;

  lastCaseContext = `${age ? age + 't ' : ''}${gender} - ${symptoms || additionalSymptoms || labs || `[${images.length} ảnh lâm sàng]`}`.slice(0, 65);

  const btn = document.getElementById('btnAnalyze');
  btn.disabled = true;
  document.getElementById('consultLoading').classList.remove('hidden');
  document.getElementById('consultResult').classList.add('hidden');
  document.getElementById('consultActions').classList.add('hidden');
  document.getElementById('followUpBox').classList.add('hidden');

  try {
    const markdownText = await callGeminiAPI(systemPrompt, userPrompt, images);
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
  const images = attachedImages.lookup;

  if (!query && !images.length) {
    alert('Vui lòng nhập tên thuốc/tên bệnh hoặc dán/chọn ảnh vỉ thuốc, đơn thuốc cần tra cứu!');
    return;
  }
  const type = document.querySelector('input[name="lookupType"]:checked').value;
  const highlights = [];
  if (document.getElementById('filterElderly').checked) highlights.push('Người cao tuổi (>65 tuổi)');
  if (document.getElementById('filterRenal').checked) highlights.push('Bệnh nhân Suy thận (hiệu chỉnh theo eGFR/CrCl)');
  if (document.getElementById('filterHepatic').checked) highlights.push('Bệnh nhân Suy gan');

  const highlightPrompt = highlights.length
    ? `**LƯU Ý ĐẶC BIỆT: Hãy bôi đậm và phân tích kỹ hiệu chỉnh liều / thận trọng cho nhóm: ${highlights.join(', ')}.**`
    : '';

  const systemPrompt =
    type === 'drug'
      ? `Bạn là Dược sĩ Lâm sàng & Bác sĩ chuyên khoa. Hãy cung cấp thông tin chuẩn Dược thư Quốc gia Việt Nam.
${
  images.length
    ? `NGƯỜI DÙNG CÓ ĐÍNH KÈM ${images.length} ẢNH (vỉ thuốc, hộp thuốc hoặc đơn thuốc):
- Nếu là ảnh **1 loại thuốc (vỉ/hộp/lọ thuốc)**: Nhận diện chính xác Tên thương mại, Hoạt chất gốc (INN), Hàm lượng, Dạng bào chế in trên bao bì rồi trình bày đầy đủ 6 mục bên dưới.
- Nếu là ảnh **ĐƠN THUỐC (nhiều loại thuốc)**:
  1. Lập bảng nhận diện từng thuốc trong đơn: STT | Tên thuốc trên đơn & Hàm lượng | Hoạt chất gốc (INN) | Nhóm dược lý & Công dụng | Liều/Cách dùng trên đơn & Nhận xét.
  2. Mục **Kiểm tra Tương tác thuốc & Trùng lặp hoạt chất** giữa các thuốc trong đơn (đánh dấu cảnh báo rõ nếu có).
  3. Mục **Thận trọng & Hiệu chỉnh liều** (${highlightPrompt || 'lưu ý cho người cao tuổi, suy gan, suy thận'}).
  4. Mục **Hướng dẫn uống thuốc an toàn cho bệnh nhân** (trước/sau ăn, thời điểm uống).
- Nếu chữ viết tay hoặc tên thuốc trên ảnh bị mờ không đọc chắc chắn, ghi rõ "(chữ mờ, cần đối chiếu trực tiếp)".`
    : ''
}
Khi tra cứu 1 thuốc cụ thể, trình bày đúng 6 mục sau:
## 1. Hoạt chất gốc (INN) & Biệt dược tham khảo
In đậm **Tên hoạt chất gốc** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*.
## 2. Nhóm dược lý & Cơ chế tác dụng
## 3. Vai trò lâm sàng & Chỉ định chính
## 4. Liều dùng tham khảo (Người lớn chuẩn, đường dùng, thời điểm uống)
## 5. Chống chỉ định & Thận trọng đặc biệt
${highlightPrompt}
## 6. Tương tác thuốc cần cảnh báo
Cuối cùng ghi chú: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`
      : `Bạn là Bác sĩ Chuyên khoa. ${
          images.length
            ? `Trước tiên, hãy đọc và tóm tắt chính xác chẩn đoán / kết quả xét nghiệm / cận lâm sàng có trong ${images.length} ảnh đính kèm (nếu phần nào mờ hãy ghi chú rõ). Sau đó, `
            : ''
        }Hãy tóm tắt chuẩn mực Tiêu chuẩn Chẩn đoán và Phác đồ Điều trị bệnh lý được hỏi theo hướng dẫn Bộ Y tế Việt Nam và WHO/Hiệp hội chuyên khoa quốc tế (gồm: Đại cương & Nguyên nhân, Triệu chứng & Cận lâm sàng chẩn đoán, Phác đồ thuốc ưu tiên hoạt chất gốc + ví dụ biệt dược VN, Dinh dưỡng & Sinh hoạt).`;

  const userPrompt = query
    ? `Tra cứu: ${query}${images.length ? ` (kèm ${images.length} ảnh chụp đính kèm)` : ''}`
    : `Hãy đọc và phân tích chi tiết ${images.length} ảnh chụp đính kèm.`;

  const btn = document.getElementById('btnLookup');
  btn.disabled = true;
  document.getElementById('lookupLoading').classList.remove('hidden');
  document.getElementById('lookupResultBox').classList.add('hidden');

  try {
    const res = await callGeminiAPI(systemPrompt, userPrompt, images);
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
