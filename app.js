(function () {
    "use strict";

    var state = {
        bootstrap: null,
        csrfToken: "",
        user: null,
        doctor: null,
        date: null,
        duration: 0,
        dateOffset: 0,
        slots: [],
        appointments: [],
        hold: null,
        bookingKey: null,
        holdTimer: null,
        refreshTimer: null,
        holdSequence: 0,
        holdPending: false,
        bookingPending: false,
        slotSequence: 0,
        slotAbort: null,
        appointmentSequence: 0,
        hospitalClockStartedAt: 0,
        activeModal: null,
        modalReturnFocus: null,
        confirmationAction: null
    };

    var apiUrl = "api.ashx?action=";
    var statusLabels = {
        confirmed: "Onaylı",
        cancelledByPatient: "Hasta tarafından iptal",
        cancelledByStaff: "Personel tarafından iptal"
    };

    function el(id) { return document.getElementById(id); }

    function cookie(name) {
        var match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&") + "=([^;]*)"));
        return match ? decodeURIComponent(match[1]) : "";
    }

    function api(action, method, data, extra) {
        var options = {
            method: method || "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" }
        };
        extra = extra || {};
        if (extra.signal) options.signal = extra.signal;
        if (extra.keepalive) options.keepalive = true;
        if (options.method === "POST") {
            options.headers["Content-Type"] = "application/json";
            options.headers["X-Zilan-Randevu-Csrf"] = state.csrfToken || cookie("ZILAN_RANDEVU_CSRF");
            options.body = JSON.stringify(data || {});
        }
        return fetch(apiUrl + action, options).then(function (response) {
            return response.json().catch(function () {
                return { ok: false, error: "Sunucu yanıtı okunamadı." };
            }).then(function (payload) {
                if (payload.csrfToken) state.csrfToken = payload.csrfToken;
                if (!response.ok || !payload.ok) {
                    var error = new Error(payload.error || "İşlem tamamlanamadı.");
                    error.status = response.status;
                    error.payload = payload;
                    throw error;
                }
                return payload;
            });
        });
    }

    function toast(message, isError) {
        var node = el("zr-toast");
        node.textContent = message;
        node.className = "zr-toast" + (isError ? " is-error" : "");
        node.hidden = false;
        window.clearTimeout(node._timer);
        node._timer = window.setTimeout(function () { node.hidden = true; }, 4600);
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character];
        });
    }

    function initials(name) {
        return String(name || "Z").split(/\s+/).filter(Boolean).slice(0, 2).map(function (part) {
            return part.charAt(0);
        }).join("").toUpperCase();
    }

    function isoDate(date) {
        return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    }

    function parseLocal(value) {
        var parts = String(value || "").split(/[-T:]/).map(Number);
        return new Date(parts[0], parts[1] - 1, parts[2], parts[3] || 0, parts[4] || 0, parts[5] || 0);
    }

    function formatDate(date, options) {
        return new Intl.DateTimeFormat("tr-TR", options).format(date);
    }

    function hospitalNow() {
        if (!state.bootstrap || !state.bootstrap.hospitalNow) return new Date();
        var captured = parseLocal(state.bootstrap.hospitalNow);
        var elapsed = state.hospitalClockStartedAt ? Date.now() - state.hospitalClockStartedAt : 0;
        return new Date(captured.getTime() + Math.max(0, elapsed));
    }

    function sameDay(left, right) {
        return isoDate(left) === isoDate(right);
    }

    function setStep(step) {
        document.querySelectorAll("[data-zr-step]").forEach(function (node) {
            var active = Number(node.getAttribute("data-zr-step")) === step;
            node.classList.toggle("is-active", active);
            if (active) node.setAttribute("aria-current", "step");
            else node.removeAttribute("aria-current");
        });
    }

    function setBackgroundInactive(inactive) {
        [document.querySelector(".zr-header"), el("zr-main"), document.querySelector(".zr-footer")].forEach(function (node) {
            if (!node) return;
            if ("inert" in node) node.inert = inactive;
            if (inactive) node.setAttribute("aria-hidden", "true");
            else node.removeAttribute("aria-hidden");
        });
    }

    function focusableElements(modal) {
        return Array.prototype.slice.call(modal.querySelectorAll("a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])")).filter(function (node) {
            return node.offsetParent !== null;
        });
    }

    function openModal(id, focusSelector, returnFocus) {
        var modal = el(id);
        if (!modal) return;
        state.activeModal = modal;
        state.modalReturnFocus = returnFocus || document.activeElement;
        modal.hidden = false;
        document.body.style.overflow = "hidden";
        setBackgroundInactive(true);
        window.setTimeout(function () {
            var target = focusSelector ? modal.querySelector(focusSelector) : focusableElements(modal)[0];
            if (target) target.focus();
        }, 20);
    }

    function closeModal(id, restoreFocus) {
        var modal = el(id);
        if (!modal) return;
        modal.hidden = true;
        if (state.activeModal === modal) state.activeModal = null;
        document.body.style.overflow = "";
        setBackgroundInactive(false);
        if (restoreFocus !== false && state.modalReturnFocus && typeof state.modalReturnFocus.focus === "function") {
            state.modalReturnFocus.focus();
        }
        state.modalReturnFocus = null;
    }

    function handleDialogKeydown(event) {
        var modal = state.activeModal;
        if (!modal || modal.hidden) return;
        if (event.key === "Escape" && (modal.id === "zr-auth-modal" || modal.id === "zr-confirm-modal")) {
            event.preventDefault();
            if (modal.id === "zr-auth-modal") closeAuth();
            else closeConfirmation();
            return;
        }
        if (event.key !== "Tab") return;
        var items = focusableElements(modal);
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function openConfirmation(options, returnFocus) {
        var accept = el("zr-confirm-accept");
        el("zr-confirm-title").textContent = options.title;
        el("zr-confirm-copy").textContent = options.message;
        accept.querySelector("span").textContent = options.confirmLabel || "Onayla";
        accept.classList.toggle("is-danger", options.danger !== false);
        state.confirmationAction = options.onConfirm;
        openModal("zr-confirm-modal", "#zr-confirm-cancel", returnFocus);
    }

    function closeConfirmation() {
        state.confirmationAction = null;
        closeModal("zr-confirm-modal", true);
    }

    function acceptConfirmation() {
        var action = state.confirmationAction;
        state.confirmationAction = null;
        closeModal("zr-confirm-modal", true);
        if (typeof action === "function") action();
    }

    function updateAccount() {
        var button = el("zr-account-button");
        var adminLink = el("zr-admin-link");
        if (!state.user) {
            button.querySelector("small").textContent = "Hasta girişi";
            button.querySelector("strong").textContent = "Hesabım";
            button.querySelector(".zr-account-button__avatar").textContent = "G";
            button.setAttribute("aria-label", "Hasta girişi — Hesabım");
            adminLink.hidden = true;
            return;
        }
        button.querySelector("small").textContent = state.user.role === "patient" ? "Hasta hesabı" : state.user.role === "doctor" ? "Doktor hesabı" : "Randevu yöneticisi";
        button.querySelector("strong").textContent = state.user.displayName;
        button.querySelector(".zr-account-button__avatar").textContent = initials(state.user.displayName);
        button.setAttribute("aria-label", (state.user.role === "patient" ? "Hasta hesabı" : state.user.role === "doctor" ? "Doktor hesabı" : "Randevu yöneticisi") + " — " + state.user.displayName);
        adminLink.hidden = state.user.role !== "appointmentAdmin" || state.user.mustChangePassword;
    }

    function applyRoleExperience() {
        var staff = Boolean(state.user && state.user.role !== "patient");
        el("zr-workspace").hidden = staff;
        el("zr-staff-welcome").hidden = !staff;
        el("zr-staff-admin-link").hidden = !(staff && state.user.role === "appointmentAdmin");
        el("zr-new-appointment").hidden = staff;
        el("zr-appointment-filter-wrap").hidden = !staff;
        if (staff) {
            el("zr-staff-title").textContent = state.user.role === "doctor" ? "Hasta takviminiz hazır." : "Randevu operasyonu hazır.";
            el("zr-staff-copy").textContent = state.user.role === "doctor" ? "Yalnız size atanmış randevular hasta odaklı görünümde listelenir." : "Tüm prototip randevularını izleyebilir, yönetim merkezinden parametreleri değiştirebilirsiniz.";
            el("zr-appointment-filter").value = "upcoming";
        }
    }

    function renderDoctors(filter) {
        var doctors = (state.bootstrap && state.bootstrap.doctors) || [];
        filter = String(filter || "").toLocaleLowerCase("tr-TR");
        var html = doctors.filter(function (doctor) {
            return !filter || (doctor.fullName + " " + doctor.specialty).toLocaleLowerCase("tr-TR").indexOf(filter) >= 0;
        }).map(function (doctor) {
            var selected = state.doctor && state.doctor.id === doctor.id;
            return '<button type="button" class="zr-doctor-card' + (selected ? ' is-selected' : '') + '" data-doctor-id="' + escapeHtml(doctor.id) + '" aria-pressed="' + (selected ? 'true' : 'false') + '">' +
                '<span class="zr-doctor-card__avatar">' + escapeHtml(initials(doctor.fullName)) + '</span><span><strong>' + escapeHtml((doctor.title ? doctor.title + " " : "") + doctor.fullName) + '</strong><small>' + escapeHtml(doctor.specialty) + '</small></span></button>';
        }).join("");
        el("zr-doctor-list").innerHTML = html || '<div class="zr-empty-state">Aramanızla eşleşen doktor bulunamadı.</div>';
        document.querySelectorAll("[data-doctor-id]").forEach(function (button) {
            button.addEventListener("click", function () { selectDoctor(button.getAttribute("data-doctor-id")); });
        });
    }

    function clearLocalHold() {
        state.holdSequence++;
        window.clearInterval(state.holdTimer);
        state.holdTimer = null;
        state.holdPending = false;
        state.hold = null;
        state.bookingKey = null;
        updateSummary();
    }

    function releaseHoldById(holdId, silent, keepalive) {
        if (!holdId || !state.user) return Promise.resolve();
        return api("release-hold", "POST", { id: holdId }, { keepalive: Boolean(keepalive) }).catch(function (error) {
            if (!silent) toast(error.message, true);
        });
    }

    function releaseCurrentHold(silent, keepalive) {
        var holdId = state.hold && state.hold.id;
        clearLocalHold();
        return releaseHoldById(holdId, silent, keepalive);
    }

    function fullDayExceptionFor(doctor, dateId) {
        return ((state.bootstrap && state.bootstrap.exceptions) || []).some(function (item) {
            return item.date === dateId && item.allDay && (item.doctorId === "all" || item.doctorId === doctor.id);
        });
    }

    function clockMinutes(value) {
        var parts = String(value || "00:00").split(":").map(Number);
        return (parts[0] || 0) * 60 + (parts[1] || 0);
    }

    function candidateBlockedByException(doctor, dateId, startMinute, endMinute) {
        return ((state.bootstrap && state.bootstrap.exceptions) || []).some(function (item) {
            if (item.date !== dateId || (item.doctorId !== "all" && item.doctorId !== doctor.id)) return false;
            if (item.allDay) return true;
            return startMinute < clockMinutes(item.end) && clockMinutes(item.start) < endMinute;
        });
    }

    function dateHasPotential(doctor, date) {
        var now = hospitalNow();
        var dateId = isoDate(date);
        if (date < new Date(now.getFullYear(), now.getMonth(), now.getDate())) return false;
        if (doctor.workingDays.indexOf(date.getDay()) < 0 || fullDayExceptionFor(doctor, dateId)) return false;
        var duration = state.duration || ((doctor.appointmentTypes[0] || {}).minutes || 0);
        if (!duration) return false;
        var workStart = clockMinutes(doctor.workStart);
        var workEnd = clockMinutes(doctor.workEnd);
        var breakStart = clockMinutes(doctor.breakStart);
        var breakEnd = clockMinutes(doctor.breakEnd);
        var step = doctor.slotStepMinutes || 15;
        var nowMinute = sameDay(date, now) ? now.getHours() * 60 + now.getMinutes() + (now.getSeconds() > 0 ? 1 : 0) : -1;
        for (var cursor = workStart; cursor + duration <= workEnd; cursor += step) {
            var end = cursor + duration;
            if (cursor <= nowMinute) continue;
            if (cursor < breakEnd && breakStart < end) continue;
            if (!candidateBlockedByException(doctor, dateId, cursor, end)) return true;
        }
        return false;
    }

    function selectDefaultDate(base) {
        if (!state.doctor) return null;
        var horizon = state.bootstrap.settings.bookingHorizonDays || 120;
        for (var offset = 0; offset <= Math.min(14, horizon); offset += 1) {
            var candidate = new Date(base);
            candidate.setDate(base.getDate() + offset);
            if (dateHasPotential(state.doctor, candidate)) return isoDate(candidate);
        }
        return isoDate(base);
    }

    function selectDoctor(id) {
        var nextDoctor = state.bootstrap.doctors.find(function (doctor) { return doctor.id === id; }) || null;
        var changed = state.doctor && nextDoctor && state.doctor.id !== nextDoctor.id;
        if (changed) releaseCurrentHold(true);
        state.doctor = nextDoctor;
        state.dateOffset = 0;
        state.date = null;
        renderDoctors(el("zr-doctor-search").value);
        renderDurations();
        renderDates();
        updateSummary();
        setStep(2);
        loadSlots();
    }

    function renderDurations() {
        var select = el("zr-duration-select");
        var types = state.doctor ? state.doctor.appointmentTypes : [];
        if (!types.length) {
            select.innerHTML = '<option value="0">Önce doktor seçin</option>';
            state.duration = 0;
            return;
        }
        if (!types.some(function (type) { return type.minutes === state.duration; })) state.duration = types[0].minutes;
        select.innerHTML = types.map(function (type) {
            return '<option value="' + type.minutes + '"' + (type.minutes === state.duration ? ' selected' : '') + '>' + escapeHtml(type.name) + ' · ' + type.minutes + ' dk</option>';
        }).join("");
    }

    function renderDates() {
        var now = hospitalNow();
        var base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
        base.setDate(base.getDate() + state.dateOffset);
        if (!state.date) state.date = selectDefaultDate(base);
        el("zr-date-month").textContent = formatDate(base, { month: "long", year: "numeric" });
        el("zr-date-prev").disabled = state.dateOffset === 0;
        var horizon = state.bootstrap.settings.bookingHorizonDays || 120;
        el("zr-date-next").disabled = state.dateOffset + 7 > horizon;
        var html = "";
        for (var index = 0; index < 7; index += 1) {
            var day = new Date(base);
            day.setDate(base.getDate() + index);
            var dateId = isoDate(day);
            var beyondHorizon = day > new Date(now.getFullYear(), now.getMonth(), now.getDate() + horizon, 23, 59, 59);
            var exception = state.doctor && fullDayExceptionFor(state.doctor, dateId);
            var working = state.doctor && state.doctor.workingDays.indexOf(day.getDay()) >= 0;
            var className = state.date === dateId ? " is-selected" : exception ? " is-exception" : !working ? " is-closed" : "";
            var label = exception ? "İstisnai gün" : !working ? "Çalışma dışı" : "Randevu günü";
            html += '<button type="button" class="zr-date-card' + className + '" data-date="' + dateId + '" ' + (beyondHorizon ? 'disabled' : '') + ' aria-pressed="' + (state.date === dateId ? 'true' : 'false') + '" aria-label="' + escapeHtml(formatDate(day, { weekday: "long", day: "numeric", month: "long" }) + " — " + label) + '"><span>' + escapeHtml(formatDate(day, { weekday: "short" })) + '</span><strong>' + day.getDate() + '</strong><small>' + escapeHtml(formatDate(day, { month: "short" })) + '</small></button>';
        }
        el("zr-date-list").innerHTML = html;
        document.querySelectorAll("[data-date]:not([disabled])").forEach(function (button) {
            button.addEventListener("click", function () {
                if (state.date !== button.getAttribute("data-date")) releaseCurrentHold(true);
                state.date = button.getAttribute("data-date");
                renderDates();
                updateSummary();
                setStep(3);
                loadSlots();
            });
        });
    }

    function updateSummary(slot) {
        el("zr-summary-doctor").textContent = state.doctor ? ((state.doctor.title ? state.doctor.title + " " : "") + state.doctor.fullName) : "Henüz seçilmedi";
        el("zr-summary-specialty").textContent = state.doctor ? state.doctor.specialty : "—";
        el("zr-summary-avatar").textContent = state.doctor ? initials(state.doctor.fullName) : "Z";
        el("zr-summary-date").textContent = state.date ? formatDate(parseLocal(state.date + "T12:00:00"), { weekday: "long", day: "numeric", month: "long" }) : "—";
        el("zr-summary-duration").textContent = state.duration ? state.duration + " dakika" : "—";
        if (slot) el("zr-summary-time").textContent = slot.time;
        else if (!state.hold) el("zr-summary-time").textContent = "—";
        el("zr-confirm-button").disabled = !state.hold || state.bookingPending;
        el("zr-hold-card").hidden = !state.hold;
    }

    function loadSlots() {
        if (!state.doctor || !state.date || !state.duration || (state.user && state.user.role !== "patient")) {
            state.slots = [];
            el("zr-pulse-count").textContent = "0";
            el("zr-slot-grid").innerHTML = "";
            el("zr-slot-message").textContent = "Önce doktor ve tarih seçin.";
            return Promise.resolve();
        }
        var doctorId = state.doctor.id;
        var dateId = state.date;
        var duration = state.duration;
        var sequence = ++state.slotSequence;
        if (state.slotAbort && typeof state.slotAbort.abort === "function") state.slotAbort.abort();
        state.slotAbort = typeof AbortController === "function" ? new AbortController() : null;
        state.slots = [];
        el("zr-pulse-count").textContent = "0";
        el("zr-slot-grid").innerHTML = "";
        el("zr-slot-grid").setAttribute("aria-busy", "true");
        el("zr-slot-message").textContent = "Uygun zamanlar hazırlanıyor…";
        return api("slots&doctorId=" + encodeURIComponent(doctorId) + "&date=" + encodeURIComponent(dateId) + "&duration=" + duration, "GET", null, { signal: state.slotAbort && state.slotAbort.signal }).then(function (data) {
            if (sequence !== state.slotSequence || !state.doctor || state.doctor.id !== doctorId || state.date !== dateId || state.duration !== duration) return;
            if (!data.doctor || data.doctor.id !== doctorId || data.date !== dateId || data.duration !== duration) return;
            state.slots = data.slots || [];
            renderSlots();
        }).catch(function (error) {
            if (error && error.name === "AbortError") return;
            if (sequence !== state.slotSequence) return;
            el("zr-slot-message").textContent = error.message;
            toast(error.message, true);
        }).finally(function () {
            if (sequence === state.slotSequence) el("zr-slot-grid").removeAttribute("aria-busy");
        });
    }

    function renderSlots() {
        var selectable = state.slots.filter(function (slot) { return slot.status === "available" || slot.status === "mine"; }).length;
        el("zr-pulse-count").textContent = selectable;
        el("zr-slot-message").textContent = state.slots.length ? "" : "Bu gün için slot oluşturulmadı.";
        el("zr-slot-grid").innerHTML = state.slots.map(function (slot) {
            var selected = state.hold && state.hold.start === slot.start;
            var selectable = slot.selectable && !state.holdPending;
            return '<button type="button" class="zr-slot' + (selected ? ' is-selected' : '') + '" data-slot-start="' + escapeHtml(slot.start) + '" data-status="' + escapeHtml(slot.status) + '" data-selectable="' + (selectable ? 'true' : 'false') + '" aria-disabled="' + (selectable ? 'false' : 'true') + '" aria-label="' + escapeHtml(slot.time + " — " + slot.label) + '" title="' + escapeHtml(slot.label) + '"><span>' + escapeHtml(slot.time) + '</span><small class="sr-only">' + escapeHtml(slot.label) + '</small></button>';
        }).join("");
        document.querySelectorAll("[data-slot-start]").forEach(function (button) {
            button.addEventListener("click", function () {
                var slot = state.slots.find(function (candidate) { return candidate.start === button.getAttribute("data-slot-start"); });
                if (!slot || !slot.selectable) {
                    toast(slot ? slot.label : "Bu slot seçilemez.", true);
                    return;
                }
                holdSlot(slot);
            });
        });
    }

    function holdSlot(slot) {
        if (!state.user) {
            openAuth();
            toast("Slotu ayırmak için önce giriş yapın.");
            return;
        }
        if (state.user.role !== "patient") {
            toast("Randevu seçimi hasta hesabıyla yapılabilir.", true);
            return;
        }
        if (state.holdPending || state.bookingPending) return;
        var doctorId = state.doctor.id;
        var dateId = state.date;
        var duration = state.duration;
        var sequence = ++state.holdSequence;
        state.holdPending = true;
        renderSlots();
        api("hold", "POST", { doctorId: doctorId, start: slot.start, duration: duration }).then(function (data) {
            if (sequence !== state.holdSequence || !state.doctor || state.doctor.id !== doctorId || state.date !== dateId || state.duration !== duration) {
                releaseHoldById(data.hold && data.hold.id, true);
                return;
            }
            state.hold = data.hold;
            state.bookingKey = "book-" + data.hold.id;
            startHoldTimer();
            updateSummary(slot);
            renderSlots();
            setStep(4);
            toast(slot.time + " sizin için ayrıldı.");
        }).catch(function (error) {
            if (sequence !== state.holdSequence) return;
            toast(error.message, true);
            loadSlots();
        }).finally(function () {
            if (sequence !== state.holdSequence) return;
            state.holdPending = false;
            renderSlots();
            updateSummary(slot);
        });
    }

    function startHoldTimer() {
        window.clearInterval(state.holdTimer);
        function tick() {
            if (!state.hold) return;
            var left = Math.max(0, Math.floor((new Date(state.hold.expiresUtc).getTime() - Date.now()) / 1000));
            el("zr-hold-countdown").textContent = String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0");
            if (left <= 0) {
                clearLocalHold();
                loadSlots();
                toast("Slot tutma süresi doldu.", true);
            }
        }
        tick();
        state.holdTimer = window.setInterval(tick, 1000);
    }

    function finishBooking(showMessage) {
        state.bookingPending = false;
        clearLocalHold();
        loadSlots();
        loadAppointments();
        setStep(1);
        el("zr-portal").hidden = false;
        if (showMessage) toast("Randevunuz başarıyla oluşturuldu.");
        el("zr-portal").scrollIntoView({ behavior: "smooth" });
    }

    function confirmAppointment() {
        if (!state.hold || state.bookingPending) return;
        var hold = state.hold;
        state.bookingKey = state.bookingKey || ("book-" + hold.id);
        var bookingKey = state.bookingKey;
        state.bookingPending = true;
        el("zr-confirm-button").disabled = true;
        api("book", "POST", { holdId: hold.id, idempotencyKey: bookingKey }).then(function () {
            finishBooking(true);
        }).catch(function (error) {
            if (error.status === 409) {
                state.bookingPending = false;
                toast(error.message, true);
                clearLocalHold();
                loadSlots();
                return;
            }
            state.bookingPending = false;
            toast("Onay yanıtı alınamadı. Kayıt kontrol ediliyor; aynı işlem yinelenmeyecek.", true);
            el("zr-confirm-button").disabled = false;
            loadAppointments(true);
        });
    }

    function filterAppointments(items) {
        if (!state.user || state.user.role === "patient") return items;
        var filter = el("zr-appointment-filter").value;
        var now = hospitalNow();
        return items.filter(function (item) {
            var start = parseLocal(item.start);
            if (filter === "today") return sameDay(start, now);
            if (filter === "upcoming") return item.status === "confirmed" && start > now;
            if (filter === "past") return start <= now;
            if (filter === "cancelled") return item.status !== "confirmed";
            return true;
        });
    }

    function updateStaffMetrics(items) {
        var now = hospitalNow();
        el("zr-staff-today").textContent = items.filter(function (item) { return sameDay(parseLocal(item.start), now) && item.status === "confirmed"; }).length;
        el("zr-staff-upcoming").textContent = items.filter(function (item) { return parseLocal(item.start) > now && item.status === "confirmed"; }).length;
        el("zr-staff-cancelled").textContent = items.filter(function (item) { return item.status !== "confirmed"; }).length;
    }

    function renderAppointments(items) {
        if (!state.user) return;
        state.appointments = items.slice();
        var portal = el("zr-portal");
        portal.hidden = false;
        var role = state.user.role;
        el("zr-portal-title").textContent = role === "patient" ? "Randevularım" : role === "doctor" ? "Hasta takvimim" : "Randevu operasyonu";
        if (role !== "patient") updateStaffMetrics(items);
        var visible = filterAppointments(items);
        el("zr-appointment-list").innerHTML = visible.length ? visible.map(function (item) {
            var date = parseLocal(item.start);
            var title = role === "patient" ? item.doctorName : item.patientName;
            var context = role === "appointmentAdmin" ? item.doctorName + " · " : "";
            var cancelButton = item.canCancel ? '<button type="button" data-cancel-id="' + escapeHtml(item.id) + '">' + (role === "patient" ? "Randevuyu iptal et" : "İptal et") + '</button>' : '';
            return '<article class="zr-appointment-card" data-appointment-status="' + escapeHtml(item.status) + '"><div class="zr-appointment-card__top"><time>' + escapeHtml(formatDate(date, { weekday: "long", day: "numeric", month: "long" })) + " · " + escapeHtml(formatDate(date, { hour: "2-digit", minute: "2-digit" })) + '</time><span>' + escapeHtml(statusLabels[item.status] || item.status) + '</span></div><h3>' + escapeHtml(title) + '</h3><p>' + escapeHtml(context + item.duration + " dakika") + '</p>' + cancelButton + '</article>';
        }).join("") : '<div class="zr-empty-state">Bu görünümde randevu bulunmuyor.</div>';
        document.querySelectorAll("[data-cancel-id]").forEach(function (button) {
            button.addEventListener("click", function () {
                openConfirmation({
                    title: "Randevu iptal edilsin mi?",
                    message: "Bu zaman yeniden müsait hale gelecek. İşlem tamamlandıktan sonra randevu geçmişinizde iptal olarak görünür.",
                    confirmLabel: "Randevuyu iptal et",
                    onConfirm: function () {
                        api("cancel", "POST", { id: button.getAttribute("data-cancel-id") }).then(function () {
                            toast("Randevu iptal edildi.");
                            loadAppointments();
                            loadSlots();
                        }).catch(function (error) { toast(error.message, true); });
                    }
                }, button);
            });
        });
    }

    function reconcileUncertainBooking(items) {
        if (!state.hold || !state.user || state.user.role !== "patient") return false;
        var match = items.some(function (item) {
            return item.status === "confirmed" && item.doctorId === state.hold.doctorId && item.start === state.hold.start && item.duration === state.hold.duration;
        });
        if (match) finishBooking(true);
        return match;
    }

    function loadAppointments(reconcile) {
        if (!state.user) return Promise.resolve();
        var userId = state.user.id;
        var sequence = ++state.appointmentSequence;
        return api("appointments").then(function (data) {
            if (sequence !== state.appointmentSequence || !state.user || state.user.id !== userId) return;
            var items = data.appointments || [];
            if (reconcile && reconcileUncertainBooking(items)) return;
            renderAppointments(items);
        }).catch(function (error) {
            if (sequence === state.appointmentSequence && state.user && state.user.id === userId) toast(error.message, true);
        });
    }

    function openAuth() {
        var registrationAllowed = Boolean(state.bootstrap && state.bootstrap.settings.allowPatientRegistration);
        var registrationTab = document.querySelector('[data-zr-auth-tab="register"]');
        registrationTab.hidden = !registrationAllowed;
        switchAuth("login");
        openModal("zr-auth-modal", "#zr-login-form input", el("zr-account-button"));
    }

    function closeAuth() { closeModal("zr-auth-modal", true); }

    function openPasswordModal() {
        el("zr-password-form").reset();
        openModal("zr-password-modal", "input[name='newPassword']", null);
    }

    function switchAuth(tab) {
        var registration = tab === "register";
        document.querySelectorAll("[data-zr-auth-tab]").forEach(function (button) {
            var active = button.getAttribute("data-zr-auth-tab") === tab;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-selected", active ? "true" : "false");
        });
        el("zr-auth-title").textContent = registration ? "Hasta hesabınızı oluşturun." : "Tekrar hoş geldiniz.";
        el("zr-auth-copy").textContent = registration ? "Randevularınızı güvenle yönetmek için birkaç bilgiyi tamamlayın." : "Randevularınızı görmek ve yeni bir zaman ayırmak için giriş yapın.";
        el("zr-login-form").hidden = tab !== "login";
        el("zr-register-form").hidden = tab !== "register";
        var target = el(tab === "login" ? "zr-login-form" : "zr-register-form").querySelector("input");
        if (target && !el("zr-auth-modal").hidden) target.focus();
    }

    function authSubmit(event, action) {
        event.preventDefault();
        var form = event.currentTarget;
        var payload = {};
        new FormData(form).forEach(function (value, key) { payload[key] = value; });
        api(action, "POST", payload).then(function (data) {
            state.appointmentSequence++;
            state.user = data.currentUser;
            state.bootstrap.currentUser = state.user;
            updateAccount();
            applyRoleExperience();
            closeAuth();
            form.reset();
            if (state.user.mustChangePassword) openPasswordModal();
            else {
                toast("Hoş geldiniz, " + state.user.displayName + ".");
                loadAppointments();
            }
        }).catch(function (error) { toast(error.message, true); });
    }

    function completeLogout() {
        state.appointmentSequence++;
        state.slotSequence++;
        state.user = null;
        state.bootstrap.currentUser = null;
        state.appointments = [];
        clearLocalHold();
        el("zr-password-form").reset();
        updateAccount();
        applyRoleExperience();
        el("zr-portal").hidden = true;
        el("zr-appointment-list").innerHTML = "";
        closeModal("zr-password-modal", false);
        toast("Oturum kapatıldı.");
        if (state.doctor) loadSlots();
        window.setTimeout(function () { window.location.reload(); }, 500);
    }

    function logout() {
        return releaseCurrentHold(true).then(function () {
            return api("logout", "POST", {});
        }).then(completeLogout).catch(function (error) { toast(error.message, true); });
    }

    function handleAccount() {
        if (!state.user) { openAuth(); return; }
        openConfirmation({
            title: "Oturum kapatılsın mı?",
            message: state.user.displayName + " hesabından güvenli biçimde çıkış yapılacak.",
            confirmLabel: "Oturumu kapat",
            onConfirm: logout
        }, el("zr-account-button"));
    }

    function showDisabled() {
        el("zr-main").innerHTML = '<section class="zr-disabled"><span class="zr-kicker"><i></i> Zilan İç Randevu</span><h1>Prototip şu anda kapalı.</h1><p>Yönetici panelindeki feature flag ile yeniden açılabilir.</p><a class="zr-secondary-button" href="/">Ana siteye dön</a></section>';
    }

    function startRefresh() {
        window.clearInterval(state.refreshTimer);
        var milliseconds = (state.bootstrap.settings.refreshIntervalSeconds || 15) * 1000;
        state.refreshTimer = window.setInterval(function () {
            if (document.hidden) return;
            if (!state.user || state.user.role === "patient") loadSlots();
            else loadAppointments();
        }, milliseconds);
    }

    function bind() {
        el("zr-doctor-search").addEventListener("input", function () { renderDoctors(this.value); });
        el("zr-duration-select").addEventListener("change", function () {
            releaseCurrentHold(true);
            state.duration = Number(this.value);
            state.date = null;
            renderDates();
            updateSummary();
            loadSlots();
        });
        el("zr-date-prev").addEventListener("click", function () {
            releaseCurrentHold(true);
            state.dateOffset = Math.max(0, state.dateOffset - 7);
            state.date = null;
            renderDates(); updateSummary(); loadSlots();
        });
        el("zr-date-next").addEventListener("click", function () {
            releaseCurrentHold(true);
            state.dateOffset += 7;
            state.date = null;
            renderDates(); updateSummary(); loadSlots();
        });
        el("zr-confirm-button").addEventListener("click", confirmAppointment);
        el("zr-account-button").addEventListener("click", handleAccount);
        el("zr-new-appointment").addEventListener("click", function () { el("zr-workspace").scrollIntoView({ behavior: "smooth" }); });
        el("zr-appointment-filter").addEventListener("change", function () { renderAppointments(state.appointments); });
        document.querySelectorAll("[data-zr-close]").forEach(function (button) { button.addEventListener("click", closeAuth); });
        document.querySelectorAll("[data-zr-confirm-cancel]").forEach(function (button) { button.addEventListener("click", closeConfirmation); });
        el("zr-confirm-accept").addEventListener("click", acceptConfirmation);
        document.querySelectorAll("[data-zr-auth-tab]").forEach(function (button) {
            button.addEventListener("click", function () { switchAuth(button.getAttribute("data-zr-auth-tab")); });
        });
        el("zr-login-form").addEventListener("submit", function (event) { authSubmit(event, "login"); });
        el("zr-register-form").addEventListener("submit", function (event) { authSubmit(event, "register"); });
        el("zr-password-form").addEventListener("submit", function (event) {
            event.preventDefault();
            var form = event.currentTarget;
            var value = new FormData(form).get("newPassword");
            api("change-password", "POST", { newPassword: value }).then(function (data) {
                state.user = data.currentUser;
                state.bootstrap.currentUser = state.user;
                form.reset();
                closeModal("zr-password-modal", false);
                updateAccount();
                applyRoleExperience();
                toast("Parolanız güncellendi.");
                loadAppointments();
            }).catch(function (error) { toast(error.message, true); });
        });
        el("zr-password-logout").addEventListener("click", logout);
        el("zr-theme-button").addEventListener("click", function () {
            var dark = document.documentElement.getAttribute("data-zr-theme") === "dark";
            document.documentElement.setAttribute("data-zr-theme", dark ? "light" : "dark");
            try { localStorage.setItem("zilan-randevu-theme", dark ? "light" : "dark"); } catch (ignore) { }
        });
        document.addEventListener("keydown", handleDialogKeydown);
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) return;
            if (!state.user || state.user.role === "patient") loadSlots();
            else loadAppointments();
        });
        window.addEventListener("beforeunload", function () {
            if (state.hold && state.user) releaseCurrentHold(true, true);
        });
        try {
            if (localStorage.getItem("zilan-randevu-theme") === "dark") document.documentElement.setAttribute("data-zr-theme", "dark");
        } catch (ignore) { }
    }

    function init() {
        bind();
        api("bootstrap").then(function (data) {
            state.bootstrap = data;
            state.hospitalClockStartedAt = Date.now();
            state.csrfToken = data.csrfToken || state.csrfToken;
            state.user = data.currentUser;
            if (!data.settings.moduleEnabled) { showDisabled(); return; }
            updateAccount();
            applyRoleExperience();
            if (new URLSearchParams(window.location.search).get("yonetim") === "1" && !state.user) openAuth();
            renderDoctors();
            renderDurations();
            updateSummary();
            if (data.doctors.length) selectDoctor(data.doctors[0].id);
            if (state.user) {
                if (state.user.mustChangePassword) openPasswordModal();
                else loadAppointments();
            }
            startRefresh();
        }).catch(function (error) { toast(error.message, true); });
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
}());
