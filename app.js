const AttendanceApp = (() => {
  const STORAGE_KEY = 'x3_attendance_v1';
  const SESSION_KEY = 'x3_admin_session_v1';
  const ADMIN_PIN = '123456';

  const STUDENTS = [
    { id: 'X3-001', name: 'Alya Putri' },
    { id: 'X3-002', name: 'Arya Winata' },
    { id: 'X3-003', name: 'Bima Pratama' },
    { id: 'X3-004', name: 'Citra Maharani' },
    { id: 'X3-005', name: 'Daffa Ramadhan' }
  ];

  const STATUS = {
    PRESENT: 'Hadir',
    PERMIT: 'Izin',
    SICK: 'Sakit',
    MISSING: 'Belum Absen'
  };

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function localDateKey(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function isWeekday(dateLike) {
    const d = dateLike instanceof Date ? dateLike : new Date(`${dateLike}T00:00:00`);
    const day = d.getDay();
    return day >= 1 && day <= 5;
  }

  function formatDate(dateKey) {
    const d = new Date(`${dateKey}T00:00:00`);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    }).format(d);
  }

  function formatTime(iso) {
    if (!iso) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(new Date(iso));
  }

  function createEmptyRecord(studentId, dateKey) {
    return {
      studentId,
      date: dateKey,
      status: STATUS.MISSING,
      timestamp: null,
      note: ''
    };
  }

  function loadData() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function getDayRecords(dateKey) {
    const data = loadData();
    return STUDENTS.map(student => {
      const saved = data[dateKey]?.[student.id];
      return {
        ...createEmptyRecord(student.id, dateKey),
        ...(saved || {})
      };
    });
  }

  function setRecord(dateKey, studentId, patch) {
    const data = loadData();
    if (!data[dateKey]) data[dateKey] = {};
    const previous = data[dateKey][studentId] || createEmptyRecord(studentId, dateKey);
    data[dateKey][studentId] = { ...previous, ...patch };
    saveData(data);
  }

  function setStatus(dateKey, studentId, status, note = '') {
    if (status === STATUS.MISSING) {
      removeRecord(dateKey, studentId);
      return;
    }
    setRecord(dateKey, studentId, {
      status,
      note,
      timestamp: new Date().toISOString()
    });
  }

  function removeRecord(dateKey, studentId) {
    const data = loadData();
    if (data[dateKey]?.[studentId]) {
      delete data[dateKey][studentId];
      if (Object.keys(data[dateKey]).length === 0) delete data[dateKey];
      saveData(data);
    }
  }

  function findStudentByQr(raw) {
    const value = String(raw || '').trim();
    const normalized = value.toLowerCase();
    return STUDENTS.find(s =>
      s.id.toLowerCase() === normalized ||
      s.name.toLowerCase() === normalized
    ) || null;
  }

  function scanStudent(raw) {
    const dateKey = localDateKey();
    if (!isWeekday(dateKey)) {
      return { ok: false, message: 'Absensi hanya tersedia Senin–Jumat.' };
    }

    const student = findStudentByQr(raw);
    if (!student) {
      return { ok: false, message: 'QR tidak dikenali. Gunakan ID seperti X3-001.' };
    }

    const existing = getDayRecords(dateKey).find(r => r.studentId === student.id);
    if (existing && existing.status !== STATUS.MISSING) {
      return { ok: false, duplicate: true, student, record: existing, message: `${student.name} sudah tercatat ${existing.status.toLowerCase()} pada ${formatTime(existing.timestamp)}.` };
    }

    setStatus(dateKey, student.id, STATUS.PRESENT, 'Scan QR');
    return {
      ok: true,
      student,
      record: getDayRecords(dateKey).find(r => r.studentId === student.id),
      message: `${student.name} berhasil dicatat sebagai Hadir.`
    };
  }

  function summarize(records) {
    return records.reduce((acc, record) => {
      const key = record.status;
      if (key === STATUS.PRESENT) acc.present++;
      else if (key === STATUS.PERMIT) acc.permit++;
      else if (key === STATUS.SICK) acc.sick++;
      else acc.missing++;
      return acc;
    }, { present: 0, permit: 0, sick: 0, missing: 0 });
  }

  function statusClasses(status) {
    if (status === STATUS.PRESENT) return 'bg-emerald-500 text-white';
    if (status === STATUS.PERMIT) return 'bg-amber-500 text-white';
    if (status === STATUS.SICK) return 'bg-rose-500 text-white';
    return 'bg-slate-200 text-slate-700';
  }

  function initScannerPage() {
    const today = new Date();
    const todayKey = localDateKey(today);
    const todayBadge = document.getElementById('todayBadge');
    const dayStatus = document.getElementById('dayStatus');
    const closedState = document.getElementById('closedState');
    const reader = document.getElementById('reader');
    const startButton = document.getElementById('startButton');
    const stopButton = document.getElementById('stopButton');
    const scanMessage = document.getElementById('scanMessage');

    todayBadge.textContent = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(today);
    const open = isWeekday(today);

    dayStatus.textContent = open ? 'Buka' : 'Tutup';
    dayStatus.className = `border px-2 py-1 text-xs font-medium ${open ? 'border-emerald-200 text-emerald-700' : 'border-amber-200 text-amber-700'}`;
    if (!open) {
      closedState.classList.remove('hidden');
      reader.classList.add('hidden');
      startButton.disabled = true;
      startButton.classList.add('opacity-50', 'cursor-not-allowed');
    }

    let scanner = null;
    let running = false;

    function refreshToday() {
      const records = getDayRecords(todayKey);
      const sum = summarize(records);
      document.getElementById('countPresent').textContent = sum.present;
      document.getElementById('countPermit').textContent = sum.permit;
      document.getElementById('countSick').textContent = sum.sick;
      document.getElementById('countMissing').textContent = sum.missing;

      const list = document.getElementById('todayList');
      list.innerHTML = records
        .filter(r => r.status !== STATUS.MISSING)
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        .map(r => {
          const student = STUDENTS.find(s => s.id === r.studentId);
          return `
            <div class="flex items-center justify-between border border-slate-200 px-3 py-2">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">${student.name}</p>
                <p class="text-xs text-slate-500">${r.note || 'Tanpa catatan'}</p>
              </div>
              <div class="ml-3 text-right">
                <span class="inline-block px-2 py-1 text-[11px] font-medium ${statusClasses(r.status)}">${r.status}</span>
                <p class="mt-1 text-[11px] text-slate-400">${formatTime(r.timestamp)}</p>
              </div>
            </div>`;
        }).join('') || '<p class="border border-dashed border-slate-300 p-4 text-sm text-slate-500">Belum ada absensi hari ini.</p>';
    }

    function stopScanner() {
      if (scanner && running) {
        scanner.stop().catch(() => {});
      }
      running = false;
      stopButton.disabled = true;
      startButton.disabled = !open;
    }

    async function startScanner() {
      if (!open || running) return;
      if (typeof Html5Qrcode === 'undefined') {
        scanMessage.textContent = 'Library QR belum termuat. Periksa koneksi internet.';
        return;
      }
      scanMessage.textContent = 'Meminta akses kamera…';
      scanner = new Html5Qrcode('reader');

      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async decodedText => {
            const result = scanStudent(decodedText);
            scanMessage.textContent = result.message;
            if (result.ok) {
              scanMessage.className = 'mt-4 min-h-5 text-sm text-emerald-700';
              refreshToday();
              await new Promise(resolve => setTimeout(resolve, 900));
            } else if (result.duplicate) {
              scanMessage.className = 'mt-4 min-h-5 text-sm text-amber-700';
            } else {
              scanMessage.className = 'mt-4 min-h-5 text-sm text-rose-700';
            }
          },
          () => {}
        );
        running = true;
        startButton.disabled = true;
        stopButton.disabled = false;
        scanMessage.className = 'mt-4 min-h-5 text-sm text-slate-600';
        scanMessage.textContent = 'Kamera aktif. Arahkan QR siswa ke kotak pemindaian.';
      } catch (error) {
        scanMessage.className = 'mt-4 min-h-5 text-sm text-rose-700';
        scanMessage.textContent = `Kamera gagal dibuka: ${error?.message || 'izin kamera ditolak'}.`;
        running = false;
      }
    }

    startButton.addEventListener('click', startScanner);
    stopButton.addEventListener('click', stopScanner);
    window.addEventListener('beforeunload', stopScanner);
    refreshToday();
  }

  function initCalendarPage() {
    const state = {
      cursor: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
      selected: localDateKey()
    };

    const monthLabel = document.getElementById('monthLabel');
    const grid = document.getElementById('calendarGrid');

    function renderCalendar() {
      monthLabel.textContent = new Intl.DateTimeFormat('id-ID', {
        month: 'long', year: 'numeric'
      }).format(state.cursor);

      const year = state.cursor.getFullYear();
      const month = state.cursor.getMonth();
      const first = new Date(year, month, 1);
      const firstDay = first.getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      grid.innerHTML = '';

      for (let i = 0; i < firstDay; i++) {
        grid.insertAdjacentHTML('beforeend', '<div class="min-h-16 border border-transparent"></div>');
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const key = localDateKey(date);
        const weekday = date.getDay();
        const weekdayOpen = weekday >= 1 && weekday <= 5;
        const sum = summarize(getDayRecords(key));
        const isSelected = key === state.selected;
        const isToday = key === localDateKey();

        const button = document.createElement('button');
        button.type = 'button';
        button.className = `min-h-16 border p-2 text-left transition hover:border-slate-400 ${isSelected ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'} ${weekdayOpen ? 'bg-white' : 'bg-slate-100'}`;
        button.innerHTML = `
          <div class="flex items-center justify-between gap-1">
            <span class="text-sm font-medium ${isToday ? 'underline underline-offset-4' : ''}">${day}</span>
            ${weekdayOpen ? `<span class="h-2 w-2 bg-emerald-500" title="Hari kerja"></span>` : ''}
          </div>
          ${weekdayOpen ? `
            <div class="mt-2 space-y-1">
              <div class="text-[10px] text-slate-500">${sum.present} hadir · ${sum.permit} izin · ${sum.sick} sakit</div>
              <div class="h-1 bg-slate-200"><div class="h-1 bg-emerald-500" style="width:${Math.round((sum.present / STUDENTS.length) * 100)}%"></div></div>
            </div>` : `<div class="mt-3 text-[10px] text-slate-400">Libur</div>`}
        `;
        button.addEventListener('click', () => {
          state.selected = key;
          renderCalendar();
          renderSelected();
        });
        grid.appendChild(button);
      }
    }

    function renderSelected() {
      const selected = new Date(`${state.selected}T00:00:00`);
      const open = isWeekday(selected);
      document.getElementById('selectedTitle').textContent = formatDate(state.selected);
      document.getElementById('selectedSubtitle').textContent = open ? 'Ringkasan absensi seluruh siswa.' : 'Tanggal akhir pekan — absensi tidak aktif.';

      const records = getDayRecords(state.selected);
      const sum = summarize(records);
      document.getElementById('detailPresent').textContent = sum.present;
      document.getElementById('detailPermit').textContent = sum.permit;
      document.getElementById('detailSick').textContent = sum.sick;
      document.getElementById('detailMissing').textContent = sum.missing;

      document.getElementById('detailList').innerHTML = records.map(r => {
        const student = STUDENTS.find(s => s.id === r.studentId);
        return `
          <div class="flex items-center justify-between gap-3 px-3 py-3">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">${student.name}</p>
              <p class="text-xs text-slate-500">${r.note || 'Tidak ada catatan'}</p>
            </div>
            <div class="text-right">
              <span class="inline-block px-2 py-1 text-[11px] font-medium ${statusClasses(r.status)}">${r.status}</span>
              <p class="mt-1 text-[11px] text-slate-400">${formatTime(r.timestamp)}</p>
            </div>
          </div>`;
      }).join('');
    }

    document.getElementById('prevMonth').addEventListener('click', () => {
      state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() - 1, 1);
      renderCalendar();
    });
    document.getElementById('nextMonth').addEventListener('click', () => {
      state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + 1, 1);
      renderCalendar();
    });

    renderCalendar();
    renderSelected();
  }

  function initAdminPage() {
    const loginSection = document.getElementById('loginSection');
    const adminSection = document.getElementById('adminSection');

    const dateInput = document.getElementById('adminDate');
    const studentSelect = document.getElementById('adminStudent');
    const statusSelect = document.getElementById('adminStatus');
    const noteInput = document.getElementById('adminNote');

    dateInput.value = localDateKey();

    studentSelect.innerHTML = STUDENTS.map(s => `<option value="${s.id}">${s.name} — ${s.id}</option>`).join('');

    function isLoggedIn() {
      return sessionStorage.getItem(SESSION_KEY) === 'true';
    }

    function showAdmin() {
      loginSection.classList.add('hidden');
      adminSection.classList.remove('hidden');
      refreshAdmin();
    }

    function showLogin() {
      loginSection.classList.remove('hidden');
      adminSection.classList.add('hidden');
    }

    function refreshAdmin() {
      const dateKey = dateInput.value || localDateKey();
      document.getElementById('adminListSubtitle').textContent = formatDate(dateKey);
      const records = getDayRecords(dateKey);
      const body = document.getElementById('adminTableBody');

      body.innerHTML = records.map(r => {
        const student = STUDENTS.find(s => s.id === r.studentId);
        return `
          <tr class="border-b border-slate-100">
            <td class="px-4 py-3">
              <div class="font-medium">${student.name}</div>
              <div class="text-xs text-slate-400">${student.id}</div>
            </td>
            <td class="px-4 py-3"><span class="inline-block px-2 py-1 text-[11px] font-medium ${statusClasses(r.status)}">${r.status}</span></td>
            <td class="px-4 py-3 text-slate-500">${formatTime(r.timestamp)}</td>
            <td class="px-4 py-3 text-slate-500">${r.note || '-'}</td>
          </tr>`;
      }).join('');

      const selectedRecord = records.find(r => r.studentId === studentSelect.value);
      statusSelect.value = selectedRecord?.status || STATUS.MISSING;
      noteInput.value = selectedRecord?.note || '';
    }

    document.getElementById('loginButton').addEventListener('click', () => {
      const pin = document.getElementById('adminPin').value.trim();
      if (pin === ADMIN_PIN) {
        sessionStorage.setItem(SESSION_KEY, 'true');
        document.getElementById('loginMessage').textContent = '';
        showAdmin();
      } else {
        document.getElementById('loginMessage').textContent = 'PIN salah.';
      }
    });

    document.getElementById('logoutButton').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_KEY);
      showLogin();
    });

    dateInput.addEventListener('change', refreshAdmin);
    studentSelect.addEventListener('change', refreshAdmin);

    document.getElementById('saveAttendanceButton').addEventListener('click', () => {
      const dateKey = dateInput.value;
      const studentId = studentSelect.value;
      const status = statusSelect.value;
      const note = noteInput.value.trim();

      if (!dateKey || !studentId) return;

      if (status === STATUS.MISSING) {
        removeRecord(dateKey, studentId);
      } else {
        setStatus(dateKey, studentId, status, note);
      }

      document.getElementById('saveMessage').textContent = 'Perubahan berhasil disimpan.';
      refreshAdmin();
      setTimeout(() => {
        document.getElementById('saveMessage').textContent = '';
      }, 2500);
    });

    document.getElementById('resetDayButton').addEventListener('click', () => {
      const dateKey = dateInput.value;
      const data = loadData();
      delete data[dateKey];
      saveData(data);
      document.getElementById('saveMessage').textContent = 'Seluruh data pada tanggal tersebut direset.';
      refreshAdmin();
      setTimeout(() => {
        document.getElementById('saveMessage').textContent = '';
      }, 2500);
    });

    if (isLoggedIn()) showAdmin();
    else showLogin();
  }

  return {
    initScannerPage,
    initCalendarPage,
    initAdminPage,
    STUDENTS,
    isWeekday,
    localDateKey,
    getDayRecords,
    scanStudent
  };
})();
