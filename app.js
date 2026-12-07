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
const activeControllers = { consult: null, lookup: null };
const activeTimers = { consult: null, lookup: null };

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
  loadLiveGuidelinePref();
  renderSavedCases();
  initDropZone('consultDropZone', 'consult');
  initDropZone('lookupDropZone', 'lookup');
  initIosPasteBox('consultIosPasteBox', 'consult');
  initIosPasteBox('lookupIosPasteBox', 'lookup');
  initGlobalPasteHandler();
});

function loadLiveGuidelinePref() {
  const saved = localStorage.getItem('cdss_live_guidelines');
  const toggle = document.getElementById('liveGuidelineToggle');
  if (toggle) {
    toggle.checked = saved === null ? true : saved === 'true';
  }
}

function saveLiveGuidelinePref() {
  const toggle = document.getElementById('liveGuidelineToggle');
  if (toggle) {
    localStorage.setItem('cdss_live_guidelines', toggle.checked ? 'true' : 'false');
  }
}

function isLiveGuidelinesEnabled() {
  const toggle = document.getElementById('liveGuidelineToggle');
  return toggle ? toggle.checked : true;
}

function startRequestTimer(target) {
  stopRequestTimer(target);
  const start = performance.now();
  const el = document.getElementById(`${target}Timer`);
  if (el) el.textContent = '0.0 giây';
  activeTimers[target] = setInterval(() => {
    if (el) el.textContent = `${((performance.now() - start) / 1000).toFixed(1)} giây`;
  }, 100);
  return start;
}

function stopRequestTimer(target) {
  if (activeTimers[target]) {
    clearInterval(activeTimers[target]);
    activeTimers[target] = null;
  }
}

function abortActiveRequest(target) {
  if (activeControllers[target]) {
    activeControllers[target].abort();
    activeControllers[target] = null;
  }
  stopRequestTimer(target);
}

function renderGroundingSources(containerId, sources, elapsedSec, usedWebSearch) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const unique = [];
  const seen = new Set();
  for (const s of sources || []) {
    if (s?.uri && !seen.has(s.uri)) {
      seen.add(s.uri);
      unique.push(s);
    }
  }

  const timeNote = elapsedSec
    ? `<span class="text-xs text-slate-500">⚡ Hoàn tất trong <strong>${elapsedSec} giây</strong>${usedWebSearch ? ' • Đã đối chiếu cập nhật trực tuyến' : ''}</span>`
    : '';

  if (!unique.length) {
    if (timeNote) {
      el.classList.remove('hidden');
      el.innerHTML = `<div class="flex items-center justify-between flex-wrap gap-2">${timeNote}</div>`;
    } else {
      el.classList.add('hidden');
      el.innerHTML = '';
    }
    return;
  }

  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
      <p class="font-bold text-[#0F4C81]">🌐 Nguồn cập nhật Y Dược &amp; Phác đồ trực tuyến:</p>
      ${timeNote}
    </div>
    <div class="flex flex-wrap gap-2">
      ${unique
        .slice(0, 8)
        .map(
          (s) =>
            `<a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer" class="source-chip">🔗 ${escapeHtml(s.title || s.uri)}</a>`
        )
        .join('')}
    </div>`;
}

// Quản lý ảnh đính kèm (iPhone / Android / Windows: Ctrl+V, Chạm giữ Dán, Kéo thả, Chọn file, Chụp ảnh)
function isLikelyImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  const name = String(file.name || '').toLowerCase();
  return /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/.test(name);
}

function guessMimeType(file) {
  if (file.type && file.type.startsWith('image/')) return file.type;
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.heic')) return 'image/heic';
  if (name.endsWith('.heif')) return 'image/heif';
  return 'image/jpeg';
}

function extractClipboardImages(clipboardData) {
  const files = [];
  if (clipboardData?.items) {
    for (const item of clipboardData.items) {
      if (item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (!files.length && clipboardData?.files?.length) {
    for (const f of clipboardData.files) {
      if (isLikelyImageFile(f)) files.push(f);
    }
  }
  return files;
}

async function handleIosPasteBoxContent(box, target) {
  const imgs = Array.from(box.querySelectorAll('img'));
  const files = [];
  for (const imgEl of imgs) {
    const src = imgEl.getAttribute('src') || '';
    if (src.startsWith('data:image/') || src.startsWith('blob:')) {
      try {
        const res = await fetch(src);
        const blob = await res.blob();
        files.push(new File([blob], `iphone-dan-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' }));
      } catch {
        // ignore
      }
    }
  }
  box.innerHTML = '';
  if (files.length) {
    await handleImageFiles(files, target);
  }
}

function initIosPasteBox(boxId, target) {
  const box = document.getElementById(boxId);
  if (!box) return;
  box.addEventListener('paste', (e) => {
    const files = extractClipboardImages(e.clipboardData);
    if (files.length) {
      e.preventDefault();
      e.stopPropagation();
      box.innerHTML = '';
      handleImageFiles(files, target);
    } else {
      setTimeout(() => handleIosPasteBoxContent(box, target), 60);
    }
  });
  box.addEventListener('input', () => {
    if (box.querySelector('img')) {
      handleIosPasteBoxContent(box, target);
    } else if (box.textContent.trim()) {
      box.innerHTML = '';
    }
  });
}

function initGlobalPasteHandler() {
  document.addEventListener('paste', (event) => {
    if (activeTab !== 'consult' && activeTab !== 'lookup') return;
    const imageFiles = extractClipboardImages(event.clipboardData);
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

function readFileAsRawBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) {
        reject(new Error('Dữ liệu ảnh trống.'));
        return;
      }
      resolve({
        mimeType: guessMimeType(file),
        base64,
        dataUrl,
        sizeKB: Math.round((base64.length * 3) / 4 / 1024)
      });
    };
    reader.readAsDataURL(file);
  });
}

function compressImageFile(file, maxDimension = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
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
        URL.revokeObjectURL(objectUrl);
        const base64 = dataUrl.split(',')[1];
        resolve({
          mimeType: 'image/jpeg',
          base64,
          dataUrl,
          sizeKB: Math.round((base64.length * 3) / 4 / 1024)
        });
      } catch {
        URL.revokeObjectURL(objectUrl);
        readFileAsRawBase64(file).then(resolve).catch(reject);
      }
    };
    img.onerror = () => {
      // Hỗ trợ iPhone HEIC/HEIF: gửi trực tiếp dữ liệu ảnh gốc (Gemini hỗ trợ HEIC/HEIF)
      URL.revokeObjectURL(objectUrl);
      readFileAsRawBase64(file).then(resolve).catch(reject);
    };
    img.src = objectUrl;
  });
}

async function handleImageFiles(fileList, target) {
  const max = MAX_IMAGES[target] || 3;
  const current = attachedImages[target];
  const validFiles = Array.from(fileList || []).filter(isLikelyImageFile);

  if (!validFiles.length) {
    alert('Vui lòng chọn đúng tệp hình ảnh (JPG, PNG, HEIC, WebP...).');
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

// Quản lý API Key & Tự động quét Model Gemini khả dụng (tự khắc phục lỗi Gemini 2.5 đã ngừng hỗ trợ)
function cleanApiKey(raw) {
  return String(raw || '').replace(/\s+/g, '').trim();
}

function isLegacyRetiredModel(id) {
  return /^gemini-(1\.0|1\.5|2\.0|2\.5)-/i.test(String(id || ''));
}

function getSelectedModel() {
  const saved = localStorage.getItem('cdss_gemini_model');
  if (!saved || isLegacyRetiredModel(saved)) {
    if (saved && isLegacyRetiredModel(saved)) {
      localStorage.setItem('cdss_gemini_model', 'auto');
      localStorage.removeItem('cdss_resolved_model');
    }
    return 'auto';
  }
  return saved;
}

function getCachedDiscoveredModels() {
  try {
    const list = JSON.parse(localStorage.getItem('cdss_discovered_models') || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function rankGeminiModel(id) {
  const lower = String(id || '').toLowerCase();
  let score = 0;
  if (lower === 'gemini-flash-latest') score += 120;
  else if (lower.includes('flash') && !lower.includes('lite') && !lower.includes('exp') && !lower.includes('preview')) score += 110;
  else if (lower.includes('flash') && !lower.includes('lite')) score += 95;
  else if (lower.includes('hydrogen')) score += 92;
  else if (lower.includes('flash-lite')) score += 85;
  else if (lower === 'gemini-pro-latest') score += 75;
  else if (lower.includes('pro') && !lower.includes('exp') && !lower.includes('preview')) score += 70;
  else if (lower.includes('carbon') || lower.includes('neon') || lower.includes('argon')) score += 68;
  else score += 50;

  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    score += (parseInt(verMatch[1], 10) || 0) * 10 + (parseInt(verMatch[2] || '0', 10) || 0);
  }
  if (isLegacyRetiredModel(lower)) score -= 220;
  if (lower.includes('exp')) score -= 18;
  if (lower.includes('preview')) score -= 6;
  return score;
}

async function fetchAvailableGeminiModels(apiKey) {
  const key = cleanApiKey(apiKey);
  if (!key) throw new Error('Bạn chưa nhập Gemini API Key.');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || `Không thể tải danh sách mô hình (${res.status}).`);
  }
  const excludeRe = /(embedding|imagen|veo|tts|audio|image|live|robotics|computer-use|aqa|bisection|learnlm|gemma)/i;
  const models = (data.models || [])
    .filter((m) => {
      const id = (m.name || '').replace(/^models\//, '');
      const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      return id.startsWith('gemini-') && methods.includes('generateContent') && !excludeRe.test(id);
    })
    .map((m) => ({
      id: (m.name || '').replace(/^models\//, ''),
      displayName: m.displayName || ''
    }))
    .sort((a, b) => rankGeminiModel(b.id) - rankGeminiModel(a.id));

  if (models.length) {
    localStorage.setItem('cdss_discovered_models', JSON.stringify(models));
  }
  return models;
}

function populateModelSelect(models = [], selectedValue = null) {
  const sel = document.getElementById('modelSelect');
  if (!sel) return;
  const targetVal = selectedValue !== null ? selectedValue : getSelectedModel();
  const options = [{ id: 'auto', label: '✨ Tự động chọn mô hình Gemini mới nhất (Khuyên dùng)' }];
  if (models.length) {
    models.forEach((m) => {
      options.push({
        id: m.id,
        label: m.displayName && m.displayName !== m.id ? `${m.id} — ${m.displayName}` : m.id
      });
    });
  } else {
    options.push(
      { id: 'gemini-flash-latest', label: 'gemini-flash-latest (Bản Flash mới nhất)' },
      { id: 'gemini-pro-latest', label: 'gemini-pro-latest (Bản Pro chuyên sâu)' }
    );
  }
  sel.innerHTML = options.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
  sel.value = options.some((o) => o.id === targetVal) ? targetVal : 'auto';
}

async function refreshAvailableModels() {
  const key = cleanApiKey(document.getElementById('apiKeyInput').value);
  const hint = document.getElementById('modelStatusHint');
  const btn = document.getElementById('btnRefreshModels');
  if (!key) {
    alert('Vui lòng dán Gemini API Key vào ô phía trên trước khi quét Model!');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang quét...';
  }
  try {
    const models = await fetchAvailableGeminiModels(key);
    populateModelSelect(models, 'auto');
    if (hint) {
      hint.textContent = models.length
        ? `✅ Đã tìm thấy ${models.length} mô hình khả dụng (ưu tiên dùng: ${models[0].id}). Hãy bấm "Lưu cấu hình".`
        : '⚠️ Không tìm thấy mô hình tạo văn bản nào trên API Key này.';
    }
  } catch (err) {
    if (hint) hint.textContent = `❌ ${err.message}`;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔄 Quét Model từ Key';
    }
  }
}

function updateApiBadge() {
  const key = cleanApiKey(localStorage.getItem('cdss_gemini_api_key'));
  const badge = document.getElementById('apiStatusBadge');
  if (key && key.length > 10) {
    const active = localStorage.getItem('cdss_resolved_model');
    badge.textContent = active ? `✓ API (${active})` : '✓ Đã kết nối API';
    badge.className = 'text-xs px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40';
  } else {
    badge.textContent = 'Chưa có API Key';
    badge.className = 'text-xs px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40';
  }
}

function openApiModal() {
  document.getElementById('apiKeyInput').value = cleanApiKey(localStorage.getItem('cdss_gemini_api_key'));
  populateModelSelect(getCachedDiscoveredModels(), getSelectedModel());
  const speedEl = document.getElementById('speedModeSelect');
  if (speedEl) speedEl.value = localStorage.getItem('cdss_speed_mode') || 'fast';
  const modal = document.getElementById('apiModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeApiModal() {
  const modal = document.getElementById('apiModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function saveApiSettings() {
  const key = cleanApiKey(document.getElementById('apiKeyInput').value);
  const model = document.getElementById('modelSelect').value || 'auto';
  const speedMode = document.getElementById('speedModeSelect')?.value || 'fast';
  if (!key) {
    alert('Vui lòng nhập mã Gemini API Key!');
    return;
  }
  localStorage.setItem('cdss_gemini_api_key', key);
  localStorage.setItem('cdss_gemini_model', model);
  localStorage.setItem('cdss_speed_mode', speedMode);
  localStorage.removeItem('cdss_resolved_model');
  if (navigator.onLine) {
    try {
      const models = await fetchAvailableGeminiModels(key);
      populateModelSelect(models, model);
      if (model === 'auto' && models[0]) {
        localStorage.setItem('cdss_resolved_model', models[0].id);
      }
    } catch {
      // Sẽ tự động quét lại khi gửi yêu cầu đầu tiên
    }
  }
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
  document.getElementById('consultSources').classList.add('hidden');
}

// Xây dựng thinkingBudget tối ưu để rút ngắn thời gian phản hồi từ vài phút xuống vài giây
function buildGenerationConfig(model, maxOutputTokens, includeThinking = true) {
  const speedMode = localStorage.getItem('cdss_speed_mode') || 'fast';
  const lower = String(model || '').toLowerCase();
  const config = {
    temperature: 0.2,
    maxOutputTokens
  };

  if (includeThinking && (lower.includes('2.5') || lower.includes('flash') || lower.includes('pro'))) {
    if (lower.includes('pro')) {
      config.thinkingConfig = { thinkingBudget: speedMode === 'deep' ? 2048 : 512 };
    } else {
      config.thinkingConfig = { thinkingBudget: speedMode === 'deep' ? 1024 : 0 };
    }
  }
  return config;
}

async function requestSingleModelStream({
  apiKey,
  model,
  systemPrompt,
  userPrompt,
  images = [],
  maxOutputTokens = 2600,
  useSearch = true,
  signal,
  onChunk
}) {
  const parts = [{ text: userPrompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64
      }
    });
  }

  let enableSearch = Boolean(useSearch);
  let enableThinking = true;
  let useStreaming = true;
  let response = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const url = useStreaming
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig: buildGenerationConfig(model, maxOutputTokens, enableThinking)
    };
    if (enableSearch) {
      body.tools = [{ googleSearch: {} }];
    }

    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });

    if (response.ok) break;

    const errData = await response.json().catch(() => ({}));
    const msg = errData.error?.message || '';
    if (response.status === 400 && /API_KEY_INVALID|API key not valid/i.test(msg)) {
      const err = new Error('Gemini API Key không hợp lệ. Vui lòng kiểm tra lại khóa tại Google AI Studio.');
      err.status = 400;
      err.isAuth = true;
      throw err;
    }
    if (response.status === 400 && enableSearch) {
      enableSearch = false;
      continue;
    }
    if (response.status === 400 && enableThinking) {
      enableThinking = false;
      continue;
    }
    if ((response.status === 400 || response.status === 405) && useStreaming) {
      useStreaming = false;
      continue;
    }
    const err = new Error(msg || `Lỗi kết nối API (${response.status})`);
    err.status = response.status;
    throw err;
  }

  if (!response || !response.ok) {
    const err = new Error('Không thể nhận phản hồi từ mô hình Gemini.');
    err.status = response?.status || 500;
    throw err;
  }

  if (!useStreaming || !response.body || typeof response.body.getReader !== 'function') {
    const data = await response.json();
    const candidate = data?.candidates?.[0];
    const text = (candidate?.content?.parts || [])
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join('')
      .trim();
    const sources = (candidate?.groundingMetadata?.groundingChunks || [])
      .filter((c) => c.web?.uri)
      .map((c) => ({ uri: c.web.uri, title: c.web.title || c.web.uri }));
    if (!text) throw new Error('Không nhận được phản hồi từ AI. Vui lòng thử lại.');
    if (onChunk) onChunk(text);
    return { text, sources, usedWebSearch: enableSearch };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  const sources = [];

  const processLine = (line) => {
    if (!line.startsWith('data:')) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr || jsonStr === '[DONE]') return;
    try {
      const parsed = JSON.parse(jsonStr);
      const candidate = parsed.candidates?.[0];
      const chunkParts = candidate?.content?.parts || [];
      let added = false;
      for (const p of chunkParts) {
        if (p.text && !p.thought) {
          fullText += p.text;
          added = true;
        }
      }
      const chunks = candidate?.groundingMetadata?.groundingChunks || [];
      for (const c of chunks) {
        if (c.web?.uri) {
          sources.push({ uri: c.web.uri, title: c.web.title || c.web.uri });
        }
      }
      if (added && onChunk) onChunk(fullText);
    } catch {
      // Bỏ qua dòng SSE chưa hoàn chỉnh
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) processLine(line);
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) processLine(line);
  }

  if (!fullText.trim()) {
    throw new Error('Không nhận được phản hồi từ AI. Vui lòng thử lại.');
  }

  return { text: fullText, sources, usedWebSearch: enableSearch };
}

// Hàm gọi Gemini API dạng Streaming SSE + Tự động dò & dự phòng Model mới nhất (không còn lỗi 2.5)
async function callGeminiAPIStream({
  systemPrompt,
  userPrompt,
  images = [],
  maxOutputTokens = 2600,
  useSearch = true,
  signal,
  onChunk
}) {
  const apiKey = cleanApiKey(localStorage.getItem('cdss_gemini_api_key'));
  const requestedModel = getSelectedModel();

  if (!apiKey) {
    openApiModal();
    throw new Error('Bạn chưa nhập Gemini API Key. Vui lòng cài đặt API Key để sử dụng.');
  }

  const candidates = [];
  const addCandidate = (id) => {
    if (id && id !== 'auto' && !candidates.includes(id)) candidates.push(id);
  };

  if (requestedModel !== 'auto' && !isLegacyRetiredModel(requestedModel)) {
    addCandidate(requestedModel);
  } else {
    const lastWorking = localStorage.getItem('cdss_resolved_model');
    if (lastWorking && !isLegacyRetiredModel(lastWorking)) addCandidate(lastWorking);
  }

  let discovered = null;
  if (candidates.length === 0) {
    discovered = await fetchAvailableGeminiModels(apiKey);
    if (!discovered.length) {
      throw new Error('Không tìm thấy mô hình Gemini nào khả dụng trên API Key này.');
    }
    populateModelSelect(discovered, requestedModel);
    discovered.slice(0, 4).forEach((m) => addCandidate(m.id));
  }

  let lastErr = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const result = await requestSingleModelStream({
        apiKey,
        model,
        systemPrompt,
        userPrompt,
        images,
        maxOutputTokens,
        useSearch,
        signal,
        onChunk
      });
      localStorage.setItem('cdss_resolved_model', model);
      updateApiBadge();
      return result;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
      if (err.isAuth || err.status === 401 || err.status === 403) {
        throw err;
      }
      if (!discovered) {
        try {
          discovered = await fetchAvailableGeminiModels(apiKey);
          populateModelSelect(discovered, 'auto');
          discovered.slice(0, 5).forEach((m) => addCandidate(m.id));
        } catch {
          // giữ lỗi gốc
        }
      }
    }
  }

  throw lastErr || new Error('Không thể kết nối với các mô hình Gemini. Hãy mở Cài đặt API Key và bấm "Quét Model từ Key".');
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
  const useSearch = isLiveGuidelinesEnabled();
  const currentYear = new Date().getFullYear();

  const imageInstruction = images.length
    ? `\nQUY TẮC ĐỌC ẢNH ĐÍNH KÈM (${images.length} ảnh):
- Trước tiên, tạo mục **## 0. Tóm tắt dữ liệu đọc từ ảnh đính kèm**: Trích xuất chính xác các chỉ số XN bất thường, kết luận CĐHA hoặc danh sách thuốc (biệt dược, hoạt chất INN, hàm lượng, liều) trên đơn/vỉ thuốc. Nếu có đơn thuốc, kiểm tra trùng lặp hoạt chất & tương tác quan trọng. Phần nào mờ ghi rõ "(chữ mờ, cần đối chiếu lại)".\n`
    : '';

  const updateInstruction = `TIÊU CHUẨN CẬP NHẬT (${currentYear}):
- Tự động áp dụng tiêu chuẩn chẩn đoán và phác đồ điều trị MỚI NHẤT của **Bộ Y tế Việt Nam**, **Dược thư Quốc gia VN** và các hiệp hội quốc tế uy tín (**WHO, ESC, ADA, GOLD, GINA, KDIGO, AHA/ACC, IDSA, NCCN**).
- Viết **súc tích, sắc nét, ưu tiên bảng biểu và gạch đầu dòng lâm sàng**, tránh giải thích lan man để bác sĩ đọc nhanh trong thực hành.`;

  const systemPrompt = `Bạn là Trợ lý Hỗ trợ Quyết định Lâm sàng (CDSS) chuyên sâu dành cho Bác sĩ và Dược sĩ tại Việt Nam.
${updateInstruction}
QUY TẮC TRÌNH BÀY THUỐC: Luôn lấy **Tên hoạt chất gốc (INN)** in đậm + *(Ví dụ biệt dược phổ biến tại VN)*, kèm nhóm dược lý, vai trò (First-line/Second-line), liều chuẩn, chống chỉ định & tương tác. Cuối phần thuốc ghi chú: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*
${imageInstruction}
${
  isOnlyParaClinical
    ? `NGƯỜI DÙNG CHỈ NHẬP CẬN LÂM SÀNG / ẢNH CHỤP (CHƯA CÓ TRIỆU CHỨNG LÂM SÀNG). Xuất súc tích theo "PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG":
## Tầng 1: Nhóm nguyên nhân (Thường gặp → Ít gặp / Cảnh báo)
## Tầng 2: Gợi ý khai thác Lâm sàng & Xét nghiệm bổ sung (câu hỏi bệnh sử, dấu hiệu khám, XN khẳng định)
## Tầng 3: 1–2 Hướng bệnh lý điển hình nhất tại Việt Nam & Phác đồ tham khảo ban đầu (Thuốc, Dinh dưỡng, Vận động)
## ✨ Cập nhật Tiến bộ Y Dược & Tiêu chuẩn Chẩn đoán mới (VN & Quốc tế)
Nêu ngắn gọn 2–3 điểm cập nhật đáng chú ý nhất (tiêu chuẩn chẩn đoán/phân độ mới, dấu ấn sinh học hoặc nhóm thuốc mới được khuyến cáo).`
    : `NGƯỜI DÙNG ĐÃ CUNG CẤP DỮ LIỆU LÂM SÀNG VÀ/HOẶC CẬN LÂM SÀNG. Xuất súc tích theo 4 mục chuẩn y khoa:
> **CẢNH BÁO ĐỎ (RED FLAGS):** (Ghi rõ dấu hiệu cấp cứu cần xử trí ngay nếu có; nếu chưa có ghi ngắn gọn 1 câu).
## 1. Chẩn đoán Sơ bộ (A)
Nêu bệnh lý nghĩ tới nhiều nhất, tiêu chuẩn chẩn đoán/phân độ áp dụng và sự tương hợp lâm sàng – cận lâm sàng.
## 2. Chẩn đoán Phân biệt (B, C)
Liệt kê 2–3 bệnh dễ nhầm lẫn + XN/tiêu chí loại trừ ngắn gọn.
## 3. Phác đồ Điều trị Toàn diện
### 3.1. Điều trị Dùng thuốc (First-line & Second-line)
Bảng gọn gồm: Hoạt chất & Biệt dược VN | Nhóm & Vai trò | Liều tham khảo | Chống chỉ định & Tương tác chính.
### 3.2. Dinh dưỡng Điều trị & Nghỉ ngơi – Vận động Phục hồi
Gạch đầu dòng ngắn gọn: thực phẩm nên ăn / cần kiêng; tư thế và mức độ vận động phù hợp.
## 4. ✨ Cập nhật Tiến bộ Y Dược & Tiêu chuẩn mới (VN & Quốc tế)
Tóm tắt 2–3 điểm cập nhật mới nhất từ hướng dẫn Bộ Y tế VN / Hội chuyên khoa quốc tế (thuốc thế hệ mới, mục tiêu điều trị hoặc tiêu chuẩn chẩn đoán mới).`
}`;

  const userPrompt = `Dữ liệu bệnh nhân:
- Tuổi: ${age || 'Chưa rõ'} | Giới: ${gender} | Cân nặng: ${weight ? weight + ' kg' : 'Chưa rõ'}
- Tiền sử & Dị ứng: ${history || 'Chưa ghi nhận'}
- Lâm sàng: ${symptoms || 'Không có (Chỉ có dữ liệu cận lâm sàng / ảnh đính kèm)'}
- Bổ sung vừa khai thác: ${additionalSymptoms || 'Không có'}
- Cận lâm sàng nhập tay: ${labs || 'Không nhập tay'}
- Ảnh đính kèm: ${images.length ? `${images.length} ảnh chụp phiếu XN / CĐHA / đơn thuốc / vỉ hộp thuốc` : 'Không có'}`;

  lastCaseContext = `${age ? age + 't ' : ''}${gender} - ${symptoms || additionalSymptoms || labs || `[${images.length} ảnh lâm sàng]`}`.slice(0, 65);

  abortActiveRequest('consult');
  const controller = new AbortController();
  activeControllers.consult = controller;
  const startTime = startRequestTimer('consult');

  const btn = document.getElementById('btnAnalyze');
  const resultEl = document.getElementById('consultResult');
  const statusEl = document.getElementById('consultStatusText');
  btn.disabled = true;
  if (statusEl) {
    statusEl.textContent = useSearch
      ? 'Đang đối chiếu tiến bộ Y Dược & phác đồ mới nhất (VN & Quốc tế)...'
      : 'Đang phân tích lâm sàng tốc độ cao...';
  }
  document.getElementById('consultLoading').classList.remove('hidden');
  document.getElementById('consultActions').classList.add('hidden');
  document.getElementById('followUpBox').classList.add('hidden');
  document.getElementById('consultSources').classList.add('hidden');
  resultEl.innerHTML = '<p class="text-slate-400 italic">Đang nhận kết quả trực tiếp...</p>';

  let renderTimer = null;
  let latestText = '';
  const scheduleRender = (text) => {
    latestText = text;
    if (!renderTimer) {
      renderTimer = setTimeout(() => {
        resultEl.innerHTML = marked.parse(latestText);
        renderTimer = null;
      }, 70);
    }
  };

  try {
    const { text, sources, usedWebSearch } = await callGeminiAPIStream({
      systemPrompt,
      userPrompt,
      images,
      maxOutputTokens: 3000,
      useSearch,
      signal: controller.signal,
      onChunk: scheduleRender
    });
    if (renderTimer) clearTimeout(renderTimer);
    lastRawMarkdown = text;
    resultEl.innerHTML = marked.parse(text);
    const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
    renderGroundingSources('consultSources', sources, elapsedSec, usedWebSearch);
    document.getElementById('consultActions').classList.remove('hidden');
    if (isOnlyParaClinical) {
      document.getElementById('followUpBox').classList.remove('hidden');
    }
  } catch (err) {
    if (renderTimer) clearTimeout(renderTimer);
    if (err.name === 'AbortError') {
      if (latestText) {
        lastRawMarkdown = latestText;
        resultEl.innerHTML = marked.parse(latestText) + '<p class="text-xs text-amber-700 mt-3 italic">⏹ Đã dừng theo yêu cầu của bác sĩ.</p>';
        document.getElementById('consultActions').classList.remove('hidden');
      } else {
        resultEl.innerHTML = '<div class="p-4 bg-amber-50 border border-amber-300 text-amber-800 rounded-xl font-medium">⏹ Đã hủy yêu cầu phân tích.</div>';
      }
    } else {
      resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-300 text-red-800 rounded-xl font-medium">⚠️ ${escapeHtml(err.message)}</div>`;
    }
  } finally {
    btn.disabled = false;
    stopRequestTimer('consult');
    activeControllers.consult = null;
    document.getElementById('consultLoading').classList.add('hidden');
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
  const useSearch = isLiveGuidelinesEnabled();
  const currentYear = new Date().getFullYear();

  const highlights = [];
  if (document.getElementById('filterElderly').checked) highlights.push('Người cao tuổi (>65 tuổi)');
  if (document.getElementById('filterRenal').checked) highlights.push('Bệnh nhân Suy thận (hiệu chỉnh theo eGFR/CrCl)');
  if (document.getElementById('filterHepatic').checked) highlights.push('Bệnh nhân Suy gan');

  const highlightPrompt = highlights.length
    ? `**LƯU Ý ĐẶC BIỆT: Bôi đậm và phân tích rõ hiệu chỉnh liều / thận trọng cho nhóm: ${highlights.join(', ')}.**`
    : '';

  const systemPrompt =
    type === 'drug'
      ? `Bạn là Dược sĩ Lâm sàng & Bác sĩ chuyên khoa. Trả lời **súc tích, chuẩn xác, dạng gạch đầu dòng / bảng gọn** theo Dược thư Quốc gia Việt Nam, Bộ Y tế VN và cập nhật dược lý quốc tế mới nhất (${currentYear} - FDA/EMA/WHO).
${
  images.length
    ? `NGƯỜI DÙNG ĐÍNH KÈM ${images.length} ẢNH (vỉ/hộp thuốc hoặc đơn thuốc):
- Nếu là **1 thuốc (vỉ/hộp/lọ)**: Nhận diện Tên thương mại, Hoạt chất (INN), Hàm lượng, Dạng bào chế rồi xuất đúng 6 mục + mục cập nhật mới bên dưới.
- Nếu là **ĐƠN THUỐC (nhiều thuốc)**:
  1. Bảng nhận diện từng thuốc: STT | Tên thuốc & Hàm lượng | Hoạt chất (INN) | Công dụng chính | Liều trên đơn & Nhận xét.
  2. **Kiểm tra Tương tác thuốc & Trùng lặp hoạt chất** trong đơn (cảnh báo rõ nếu có).
  3. **Hiệu chỉnh liều & Lưu ý an toàn** (${highlightPrompt || 'người cao tuổi, suy gan, suy thận'}) + thời điểm uống (trước/sau ăn).
- Chữ mờ ghi rõ "(chữ mờ, cần đối chiếu trực tiếp)".`
    : ''
}
Khi tra cứu 1 thuốc cụ thể, trình bày gọn sắc nét theo các mục sau:
## 1. Hoạt chất gốc (INN) & Biệt dược tham khảo
In đậm **Tên hoạt chất gốc** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*.
## 2. Nhóm dược lý & Cơ chế tác dụng (1–2 dòng)
## 3. Vai trò lâm sàng & Chỉ định chính
## 4. Liều dùng tham khảo (Người lớn chuẩn, đường dùng, trước/sau ăn)
## 5. Chống chỉ định & Thận trọng đặc biệt
${highlightPrompt}
## 6. Tương tác thuốc cần cảnh báo
## 7. ✨ Cập nhật Dược lý mới (VN & Quốc tế)
Tóm tắt 1–2 dòng tiến bộ mới nhất về chỉ định mở rộng, cảnh báo an toàn mới hoặc thuốc thế hệ thay thế (nếu có).
Cuối cùng ghi chú: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`
      : `Bạn là Bác sĩ Chuyên khoa. Trả lời **súc tích, sắc nét** theo hướng dẫn cập nhật MỚI NHẤT (${currentYear}) của **Bộ Y tế Việt Nam** và các hiệp hội quốc tế (**WHO, ESC, ADA, GOLD, GINA, KDIGO, AHA/ACC, NCCN**). ${
          images.length
            ? `Trước tiên, tóm tắt chính xác kết quả/chẩn đoán từ ${images.length} ảnh đính kèm (phần mờ ghi rõ). Sau đó trình bày:`
            : 'Trình bày ngắn gọn gồm:'
        }
## 1. Tiêu chuẩn Chẩn đoán & Phân độ mới nhất
## 2. Phác đồ Điều trị chuẩn (Thuốc ưu tiên Hoạt chất INN + ví dụ biệt dược VN, bảng gọn)
## 3. Dinh dưỡng & Sinh hoạt
## 4. ✨ Tiến bộ Y Dược & Điểm mới cập nhật (VN & Quốc tế)`;

  const userPrompt = query
    ? `Tra cứu nhanh: ${query}${images.length ? ` (kèm ${images.length} ảnh đính kèm)` : ''}`
    : `Đọc và phân tích nhanh ${images.length} ảnh chụp đính kèm.`;

  abortActiveRequest('lookup');
  const controller = new AbortController();
  activeControllers.lookup = controller;
  const startTime = startRequestTimer('lookup');

  const btn = document.getElementById('btnLookup');
  const resultBox = document.getElementById('lookupResultBox');
  const resultEl = document.getElementById('lookupResult');
  const statusEl = document.getElementById('lookupStatusText');

  btn.disabled = true;
  if (statusEl) {
    statusEl.textContent = useSearch
      ? 'Đang tra cứu nhanh & cập nhật tiêu chuẩn Y Dược mới nhất...'
      : 'Đang tra cứu dược lý siêu tốc...';
  }
  document.getElementById('lookupLoading').classList.remove('hidden');
  document.getElementById('lookupSources').classList.add('hidden');
  resultBox.classList.remove('hidden');
  resultEl.innerHTML = '<p class="text-slate-400 italic">Đang hiển thị kết quả trực tiếp...</p>';

  let renderTimer = null;
  let latestText = '';
  const scheduleRender = (text) => {
    latestText = text;
    if (!renderTimer) {
      renderTimer = setTimeout(() => {
        resultEl.innerHTML = marked.parse(latestText);
        renderTimer = null;
      }, 70);
    }
  };

  try {
    const { text, sources, usedWebSearch } = await callGeminiAPIStream({
      systemPrompt,
      userPrompt,
      images,
      maxOutputTokens: 2000,
      useSearch,
      signal: controller.signal,
      onChunk: scheduleRender
    });
    if (renderTimer) clearTimeout(renderTimer);
    resultEl.innerHTML = marked.parse(text);
    const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
    renderGroundingSources('lookupSources', sources, elapsedSec, usedWebSearch);
  } catch (err) {
    if (renderTimer) clearTimeout(renderTimer);
    if (err.name === 'AbortError') {
      resultEl.innerHTML = latestText
        ? marked.parse(latestText) + '<p class="text-xs text-amber-700 mt-3 italic">⏹ Đã dừng theo yêu cầu.</p>'
        : '<div class="p-4 bg-amber-50 border border-amber-300 text-amber-800 rounded-xl">⏹ Đã hủy tra cứu.</div>';
    } else {
      resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-300 text-red-800 rounded-xl">⚠️ ${escapeHtml(err.message)}</div>`;
    }
  } finally {
    btn.disabled = false;
    stopRequestTimer('lookup');
    activeControllers.lookup = null;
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
