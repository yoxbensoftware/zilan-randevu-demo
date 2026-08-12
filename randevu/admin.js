(function () {
    "use strict";

    var state = { data: null, csrfToken: "", loading: false, activeModal: null, modalReturnFocus: null, confirmationAction: null };
    var apiUrl = "../randevu/api.ashx?action=";

    function el(id) { return document.getElementById(id); }
    function byName(container, name) { return container.querySelector('[name="' + name + '"]'); }

    function cookie(name) {
        var match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&") + "=([^;]*)"));
        return match ? decodeURIComponent(match[1]) : "";
    }

    function api(action, method, data) {
        var options = { method: method || "GET", credentials: "same-origin", headers: { Accept: "application/json" } };
        if (options.method === "POST") {
            options.headers["Content-Type"] = "application/json";
            options.headers["X-Zilan-Randevu-Csrf"] = state.csrfToken || cookie("ZILAN_RANDEVU_CSRF");
            options.body = JSON.stringify(data || {});
        }
        return fetch(apiUrl + action, options).then(function (response) {
            return response.json().catch(function () { return { ok: false, error: "Yanıt okunamadı." }; }).then(function (payload) {
                if (payload.csrfToken) state.csrfToken = payload.csrfToken;
                if (!response.ok || !payload.ok) {
                    var error = new Error(payload.error || "İşlem tamamlanamadı.");
                    error.status = response.status;
                    throw error;
                }
                return payload;
            });
        });
    }

    function esc(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character];
        });
    }

    function toast(message, error) {
        var node = el("zr-admin-toast");
        node.textContent = message;
        node.className = "zr-admin-toast" + (error ? " is-error" : "");
        node.hidden = false;
        window.clearTimeout(node._timer);
        node._timer = window.setTimeout(function () { node.hidden = true; }, 4200);
    }

    function modalFocusables(modal) {
        return Array.prototype.slice.call(modal.querySelectorAll("button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex='-1'])")).filter(function (node) {
            return node.offsetParent !== null;
        });
    }

    function setModalBackground(inactive) {
        [document.querySelector(".zr-standalone-header"), document.querySelector("[data-zr-admin-root]")].forEach(function (node) {
            if (!node) return;
            if ("inert" in node) node.inert = inactive;
            if (inactive) node.setAttribute("aria-hidden", "true");
            else node.removeAttribute("aria-hidden");
        });
    }

    function openAdminModal(modal, focusSelector, returnFocus) {
        state.activeModal = modal;
        state.modalReturnFocus = returnFocus || document.activeElement;
        modal.hidden = false;
        document.body.style.overflow = "hidden";
        setModalBackground(true);
        window.setTimeout(function () {
            var focusTarget = focusSelector ? modal.querySelector(focusSelector) : modalFocusables(modal)[0];
            if (focusTarget) focusTarget.focus();
        }, 20);
    }

    function closeAdminModal(modal) {
        var focusTarget = state.modalReturnFocus;
        modal.hidden = true;
        state.activeModal = null;
        state.modalReturnFocus = null;
        document.body.style.overflow = "";
        setModalBackground(false);
        if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
    }

    function openConfirmation(options, returnFocus) {
        var modal = el("zr-admin-confirm-modal");
        el("zr-admin-confirm-title").textContent = options.title;
        el("zr-admin-confirm-copy").textContent = options.message;
        el("zr-admin-confirm-accept").childNodes[0].nodeValue = (options.confirmLabel || "Onayla") + " ";
        state.confirmationAction = options.onConfirm;
        openAdminModal(modal, "#zr-admin-confirm-cancel", returnFocus);
    }

    function closeConfirmation() {
        state.confirmationAction = null;
        closeAdminModal(el("zr-admin-confirm-modal"));
    }

    function acceptConfirmation() {
        var action = state.confirmationAction;
        closeConfirmation();
        if (typeof action === "function") action();
    }

    function openCredential(username, temporaryPassword, returnFocus) {
        el("zr-admin-credential-user").textContent = "@" + username;
        el("zr-admin-credential-value").value = temporaryPassword;
        openAdminModal(el("zr-admin-credential-modal"), "#zr-admin-credential-copy", returnFocus);
    }

    function closeCredential() {
        el("zr-admin-credential-value").value = "";
        closeAdminModal(el("zr-admin-credential-modal"));
    }

    function copyCredential() {
        var input = el("zr-admin-credential-value");
        function copied() { toast("Geçici parola panoya kopyalandı."); }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(input.value).then(copied).catch(function () {
                input.select(); document.execCommand("copy"); copied();
            });
            return;
        }
        input.select();
        document.execCommand("copy");
        copied();
    }

    function handleModalKeydown(event) {
        var modal = state.activeModal;
        if (!modal || modal.hidden) return;
        if (event.key === "Escape") {
            event.preventDefault();
            if (modal.id === "zr-admin-confirm-modal") closeConfirmation();
            else closeCredential();
            return;
        }
        if (event.key !== "Tab") return;
        var items = modalFocusables(modal);
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }

    function initials(name) {
        return String(name || "Z").split(/\s+/).filter(Boolean).slice(0, 2).map(function (part) { return part.charAt(0); }).join("").toUpperCase();
    }

    function parseLocal(value) {
        var parts = String(value || "").split(/[-T:]/).map(Number);
        return new Date(parts[0], parts[1] - 1, parts[2], parts[3] || 0, parts[4] || 0, parts[5] || 0);
    }

    function parseServerDate(value) {
        var microsoftDate = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(String(value || ""));
        if (microsoftDate) return new Date(Number(microsoftDate[1]));
        return new Date(value);
    }

    function isoDate(date) {
        return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    }

    function setLoading(loading) {
        state.loading = loading;
        document.querySelectorAll("[data-zr-admin-root] button, [data-zr-admin-root] input, [data-zr-admin-root] select").forEach(function (node) {
            if (!node.closest("#zr-admin-auth-gate")) node.disabled = node.hasAttribute("data-permanent-disabled") || loading;
        });
        document.querySelector("[data-zr-admin-root]").setAttribute("aria-busy", loading ? "true" : "false");
    }

    function setLocked(locked) {
        var root = document.querySelector("[data-zr-admin-root]");
        root.classList.toggle("is-locked", locked);
        if (el("zr-admin-auth-gate")) el("zr-admin-auth-gate").hidden = !locked;
    }

    function mutate(action, data, successMessage) {
        if (state.loading) return Promise.resolve();
        setLoading(true);
        return api(action, "POST", data).then(function (payload) {
            if (successMessage) toast(successMessage);
            return load().then(function () { return payload; });
        }).catch(function (error) {
            toast(error.message, true);
            return null;
        }).finally(function () { setLoading(false); });
    }

    function valuesFrom(container) {
        var values = {};
        container.querySelectorAll("[name]").forEach(function (input) {
            if (input.type === "checkbox") values[input.name] = input.checked;
            else if (input.type === "number") values[input.name] = Number(input.value);
            else values[input.name] = input.value;
        });
        return values;
    }

    function validateInputs(container) {
        var inputs = Array.prototype.slice.call(container.querySelectorAll("input,select"));
        for (var index = 0; index < inputs.length; index += 1) {
            if (!inputs[index].checkValidity()) {
                inputs[index].reportValidity();
                inputs[index].focus();
                return false;
            }
        }
        return true;
    }

    function populate() {
        var data = state.data;
        var settings = data.settings;
        var root = el("zr-settings-form");
        ["moduleEnabled", "publicEntryVisible", "allowPatientRegistration", "allowRecurringAppointments"].forEach(function (key) {
            byName(root, key).checked = Boolean(settings[key]);
        });
        ["holdDurationSeconds", "refreshIntervalSeconds", "bookingHorizonDays"].forEach(function (key) {
            byName(root, key).value = settings[key];
        });

        el("zr-admin-status").textContent = settings.moduleEnabled ? "Açık" : "Kapalı";
        el("zr-admin-live-dot").classList.toggle("is-on", settings.moduleEnabled);
        el("zr-metric-doctors").textContent = data.doctors.filter(function (doctor) { return doctor.active; }).length;
        el("zr-metric-step").textContent = Math.round(data.doctors.reduce(function (total, doctor) { return total + doctor.slotStepMinutes; }, 0) / Math.max(1, data.doctors.length));
        el("zr-metric-exceptions").textContent = data.exceptions.length;
        el("zr-metric-users").textContent = data.users.length;

        el("zr-exception-doctor").innerHTML = '<option value="all">Tüm doktorlar</option>' + data.doctors.map(function (doctor) {
            return '<option value="' + esc(doctor.id) + '">' + esc(doctor.fullName) + '</option>';
        }).join("");

        renderDoctors(el("zr-admin-doctor-search").value);
        renderExceptions();
        renderUsers();
        renderAppointments();
        renderAudit();
        if (data.hospitalNow) byName(el("zr-exception-form"), "date").min = data.hospitalNow.slice(0, 10);
    }

    function renderDoctors(filter) {
        filter = String(filter || "").toLocaleLowerCase("tr-TR");
        var rows = state.data.doctors.filter(function (doctor) {
            return !filter || (doctor.fullName + " " + doctor.specialty + " " + doctor.username).toLocaleLowerCase("tr-TR").indexOf(filter) >= 0;
        }).map(function (doctor) {
            var dayLabels = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];
            var workingDays = dayLabels.map(function (label, day) {
                return '<label><input type="checkbox" data-working-day="' + day + '" ' + (doctor.workingDays.indexOf(day) >= 0 ? "checked" : "") + ' />' + label + '</label>';
            }).join("");
            var currentDurations = doctor.appointmentTypes.map(function (type) { return type.minutes; });
            var appointmentDurations = [15, 30, 45, 60, 120].map(function (minutes) {
                return '<label><input type="checkbox" data-appointment-duration="' + minutes + '" ' + (currentDurations.indexOf(minutes) >= 0 ? "checked" : "") + ' />' + minutes + '</label>';
            }).join("");
            return '<tr data-doctor-row="' + esc(doctor.id) + '">' +
                '<td><strong>' + esc((doctor.title ? doctor.title + " " : "") + doctor.fullName) + '</strong><small>' + esc(doctor.specialty) + '</small></td>' +
                '<td><code>' + esc(doctor.username) + '</code></td>' +
                '<td><input type="time" data-field="workStart" value="' + esc(doctor.workStart) + '" aria-label="' + esc(doctor.fullName) + ' çalışma başlangıcı" /> – <input type="time" data-field="workEnd" value="' + esc(doctor.workEnd) + '" aria-label="' + esc(doctor.fullName) + ' çalışma bitişi" /></td>' +
                '<td><input type="time" data-field="breakStart" value="' + esc(doctor.breakStart) + '" aria-label="' + esc(doctor.fullName) + ' mola başlangıcı" /> – <input type="time" data-field="breakEnd" value="' + esc(doctor.breakEnd) + '" aria-label="' + esc(doctor.fullName) + ' mola bitişi" /></td>' +
                '<td><input type="number" data-field="slotStepMinutes" min="5" max="120" value="' + doctor.slotStepMinutes + '" aria-label="' + esc(doctor.fullName) + ' slot adımı" /></td>' +
                '<td><div class="zr-param-options" aria-label="' + esc(doctor.fullName) + ' çalışma günleri">' + workingDays + '</div></td>' +
                '<td><div class="zr-param-options" aria-label="' + esc(doctor.fullName) + ' randevu süreleri">' + appointmentDurations + '</div></td>' +
                '<td><label class="zr-admin-switch zr-admin-switch--compact"><span class="sr-only">Aktif</span><input type="checkbox" data-field="active" ' + (doctor.active ? "checked" : "") + ' /><i></i></label></td>' +
                '<td><button type="button" data-save-doctor="' + esc(doctor.id) + '">Kaydet</button></td></tr>';
        }).join("");

        el("zr-doctor-table").innerHTML = rows || '<tr><td colspan="9"><div class="zr-admin-empty">Eşleşen doktor yok.</div></td></tr>';
        document.querySelectorAll("[data-save-doctor]").forEach(function (button) {
            button.addEventListener("click", function () { saveDoctor(button.getAttribute("data-save-doctor")); });
        });
    }

    function saveDoctor(id) {
        var row = document.querySelector('[data-doctor-row="' + id + '"]');
        if (!validateInputs(row)) return;
        var payload = { id: id };
        row.querySelectorAll("[data-field]").forEach(function (input) {
            payload[input.getAttribute("data-field")] = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        });
        payload.workingDays = Array.prototype.map.call(row.querySelectorAll("[data-working-day]:checked"), function (input) { return Number(input.getAttribute("data-working-day")); });
        payload.appointmentDurations = Array.prototype.map.call(row.querySelectorAll("[data-appointment-duration]:checked"), function (input) { return Number(input.getAttribute("data-appointment-duration")); });
        if (!payload.workingDays.length || !payload.appointmentDurations.length) {
            toast("En az bir çalışma günü ve bir randevu süresi seçin.", true);
            return;
        }
        if (payload.workStart >= payload.workEnd || payload.breakStart >= payload.breakEnd || payload.breakStart < payload.workStart || payload.breakEnd > payload.workEnd) {
            toast("Çalışma ve mola saatlerini kontrol edin.", true);
            return;
        }
        mutate("admin-save-doctor", payload, "Doktor çalışma planı kaydedildi.");
    }

    function renderExceptions() {
        var items = state.data.exceptions;
        el("zr-exception-list").innerHTML = items.length ? items.map(function (item) {
            var doctor = item.doctorId === "all" ? "Tüm doktorlar" : ((state.data.doctors.find(function (candidate) { return candidate.id === item.doctorId; }) || {}).fullName || "Doktor");
            return '<article class="zr-admin-exception"><span>' + esc(item.date.slice(8, 10)) + '</span><div><strong>' + esc(item.reason || "İstisnai kapanış") + '</strong><small>' + esc(doctor + " · " + item.date + (item.allDay ? " · Tam gün" : " · " + item.start + "–" + item.end)) + '</small></div><button type="button" data-delete-exception="' + esc(item.id) + '">Kaldır</button></article>';
        }).join("") : '<div class="zr-admin-empty">Tanımlı istisnai gün bulunmuyor.</div>';

        document.querySelectorAll("[data-delete-exception]").forEach(function (button) {
            button.addEventListener("click", function () {
                openConfirmation({
                    title: "İstisna kaldırılsın mı?",
                    message: "Bu kapatma kuralı silinecek ve uygun slotlar yeniden randevuya açılabilecek.",
                    confirmLabel: "İstisnayı kaldır",
                    onConfirm: function () { mutate("admin-delete-exception", { id: button.getAttribute("data-delete-exception") }, "İstisna kaldırıldı."); }
                }, button);
            });
        });
    }

    function renderUsers() {
        var roleLabels = { appointmentAdmin: "Randevu yöneticisi", doctor: "Doktor", patient: "Hasta" };
        el("zr-user-list").innerHTML = state.data.users.map(function (user) {
            var self = state.data.currentUser && state.data.currentUser.id === user.id;
            return '<article class="zr-admin-user"><span>' + esc(initials(user.displayName)) + '</span><div><strong>' + esc(user.displayName) + '</strong><small>@' + esc(user.username) + ' · ' + esc(roleLabels[user.role] || user.role) + (self ? " · Bu hesap" : "") + (user.mustChangePassword ? " · Değişim bekliyor" : "") + '</small></div><button type="button" data-reset-user="' + esc(user.id) + '" ' + (self ? 'data-permanent-disabled disabled title="Kendi parolanızı hesap ekranından değiştirin"' : '') + '>Parolayı sıfırla</button></article>';
        }).join("");

        document.querySelectorAll("[data-reset-user]:not([disabled])").forEach(function (button) {
            button.addEventListener("click", function () {
                openConfirmation({
                    title: "Geçici parola üretilecek.",
                    message: "Kullanıcının mevcut oturumları kapanacak ve bir sonraki girişte parola değişimi zorunlu olacak.",
                    confirmLabel: "Parolayı sıfırla",
                    onConfirm: function () {
                        if (state.loading) return;
                        var userId = button.getAttribute("data-reset-user");
                        setLoading(true);
                        api("admin-reset-password", "POST", { id: userId }).then(function (payload) {
                            return load().then(function () { openCredential(payload.username, payload.temporaryPassword, document.querySelector('[data-reset-user="' + userId + '"]')); });
                        }).catch(function (error) { toast(error.message, true); }).finally(function () { setLoading(false); });
                    }
                }, button);
            });
        });
    }

    function renderAppointments() {
        if (!el("zr-admin-appointment-list") || !el("zr-admin-appointment-filter")) return;
        var now = state.data.hospitalNow ? parseLocal(state.data.hospitalNow) : new Date();
        var filter = el("zr-admin-appointment-filter").value;
        var items = (state.data.appointments || []).filter(function (item) {
            var start = parseLocal(item.start);
            if (filter === "today") return isoDate(start) === isoDate(now) && item.status === "confirmed";
            if (filter === "cancelled") return item.status !== "confirmed";
            if (filter === "upcoming") return start > now && item.status === "confirmed";
            return true;
        });
        var statuses = { confirmed: "Onaylı", cancelledByPatient: "Hasta iptal etti", cancelledByStaff: "Personel iptal etti" };
        el("zr-admin-appointment-list").innerHTML = items.length ? items.map(function (item) {
            var start = parseLocal(item.start);
            return '<article class="zr-admin-appointment"><time>' + esc(new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(start)) + '</time><div><strong>' + esc(item.patientName) + '</strong><small>' + esc(item.doctorName + " · " + item.duration + " dk") + '</small></div><span data-status="' + esc(item.status) + '">' + esc(statuses[item.status] || item.status) + '</span>' + (item.canCancel ? '<button type="button" data-cancel-appointment="' + esc(item.id) + '">İptal et</button>' : '') + '</article>';
        }).join("") : '<div class="zr-admin-empty">Bu görünümde randevu bulunmuyor.</div>';
        document.querySelectorAll("[data-cancel-appointment]").forEach(function (button) {
            button.addEventListener("click", function () {
                openConfirmation({
                    title: "Randevu iptal edilsin mi?",
                    message: "Personel iptali denetim izine yazılacak ve slot yeniden müsait hale gelecek.",
                    confirmLabel: "Randevuyu iptal et",
                    onConfirm: function () { mutate("cancel", { id: button.getAttribute("data-cancel-appointment") }, "Randevu iptal edildi."); }
                }, button);
            });
        });
    }

    function renderAudit() {
        var labels = {
            "login": "Giriş yapıldı", "login-failed": "Başarısız giriş", "register": "Hasta hesabı açıldı",
            "slot-held": "Slot tutuldu", "appointment-booked": "Randevu oluşturuldu", "appointment-cancelled": "Randevu iptal edildi",
            "settings-updated": "Ayarlar güncellendi", "doctor-schedule-updated": "Doktor planı güncellendi",
            "exception-added": "İstisna eklendi", "exception-deleted": "İstisna kaldırıldı", "password-reset": "Parola sıfırlandı",
            "password-changed": "Parola değiştirildi", "prototype-seeded": "Prototip oluşturuldu", "slot-released": "Slot serbest bırakıldı",
            "logout": "Oturum kapatıldı", "store-recovered": "JSON yedeği kurtarıldı"
        };
        var items = state.data.audit || [];
        el("zr-audit-list").innerHTML = items.length ? items.map(function (item) {
            var at = parseServerDate(item.AtUtc || item.atUtc);
            var action = item.Action || item.action;
            return '<article class="zr-admin-audit"><time>' + esc(new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(at)) + '</time><strong>' + esc(labels[action] || action) + '</strong><small>' + esc((item.EntityType || item.entityType) + " · " + (item.EntityId || item.entityId)) + '</small></article>';
        }).join("") : '<div class="zr-admin-empty">Henüz denetim kaydı yok.</div>';
    }

    function load() {
        return api("admin-settings").then(function (data) {
            state.data = data;
            setLocked(false);
            populate();
        }).catch(function (error) {
            if (error.status === 401 || error.status === 403) setLocked(true);
            else toast(error.message, true);
            throw error;
        });
    }

    function resetExceptionEditor(container) {
        byName(container, "doctorId").value = "all";
        byName(container, "date").value = "";
        byName(container, "kind").value = "custom";
        byName(container, "reason").value = "";
        byName(container, "allDay").checked = true;
        byName(container, "start").value = "09:00";
        byName(container, "end").value = "12:00";
        document.querySelector("[data-zr-partial-time]").style.display = "none";
    }

    function bind() {
        document.querySelectorAll("[data-zr-admin-confirm-cancel]").forEach(function (button) { button.addEventListener("click", closeConfirmation); });
        el("zr-admin-confirm-accept").addEventListener("click", acceptConfirmation);
        document.querySelectorAll("[data-zr-admin-credential-close]").forEach(function (button) { button.addEventListener("click", closeCredential); });
        el("zr-admin-credential-copy").addEventListener("click", copyCredential);
        document.addEventListener("keydown", handleModalKeydown);
        var settingsRoot = el("zr-settings-form");
        settingsRoot.querySelector("[data-save-settings]").addEventListener("click", function () {
            if (!validateInputs(settingsRoot)) return;
            mutate("admin-save-settings", valuesFrom(settingsRoot), "Randevu feature flag ayarları kaydedildi.");
        });

        el("zr-admin-doctor-search").addEventListener("input", function () { renderDoctors(this.value); });

        var exceptionRoot = el("zr-exception-form");
        byName(exceptionRoot, "allDay").addEventListener("change", function () {
            document.querySelector("[data-zr-partial-time]").style.display = this.checked ? "none" : "grid";
        });
        document.querySelector("[data-zr-partial-time]").style.display = "none";
        exceptionRoot.querySelector("[data-add-exception]").addEventListener("click", function () {
            var payload = valuesFrom(exceptionRoot);
            if (!validateInputs(exceptionRoot)) return;
            if (!payload.allDay && payload.start >= payload.end) { toast("İstisna başlangıcı bitiş saatinden önce olmalıdır.", true); return; }
            if (state.loading) return;
            setLoading(true);
            api("admin-add-exception", "POST", payload).then(function () {
                toast("İstisnai gün/saat eklendi.");
                resetExceptionEditor(exceptionRoot);
                return load();
            }).catch(function (error) { toast(error.message, true); }).finally(function () { setLoading(false); });
        });
        if (el("zr-admin-appointment-filter")) el("zr-admin-appointment-filter").addEventListener("change", renderAppointments);
    }

    function init() {
        bind();
        api("bootstrap").then(function (data) {
            state.csrfToken = data.csrfToken || state.csrfToken;
            return load();
        }).catch(function (error) {
            if (error.status !== 401 && error.status !== 403) toast(error.message, true);
        });
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
