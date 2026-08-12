(function () {
    "use strict";

    var nativeFetch = window.fetch.bind(window);
    var now = new Date();
    var doctors = [
        ["doctor-maziz", "Mariam Aziz", "Op. Dr.", "Göz Sağlığı ve Hastalıkları", 30],
        ["doctor-omusri", "Özgür Cem Müsri", "Op. Dr.", "Genel Cerrahi", 30],
        ["doctor-ikadandir", "İsmet Rebar Kadandır", "Uzm. Dr.", "İç Hastalıkları", 30],
        ["doctor-eokuyan", "Erhan Okuyan", "Doç. Dr.", "Kadın Hastalıkları ve Doğum", 30],
        ["doctor-aoguz", "Abdurrahim Oğuz", "Op. Dr.", "Ortopedi ve Travmatoloji", 30],
        ["doctor-nhoser", "Nezan Hoşer", "", "Beslenme ve Diyet", 45],
        ["doctor-lkaydal", "Levent Doğan Kaydal", "Uzm. Dr.", "İç Hastalıkları", 30],
        ["doctor-fmusri", "Fatma Yalçın Müsri", "Doç. Dr.", "Tıbbi Onkoloji", 45],
        ["doctor-aozel", "Abdulkadir Özel", "Uzm. Dr.", "Çocuk Sağlığı ve Hastalıkları", 30],
        ["doctor-snasiroglu", "Sedat Nasıroğlu", "Ft.", "Fizyoterapi", 60],
        ["doctor-siric", "Songül Atmaca İriç", "Op. Dr.", "Kadın Hastalıkları ve Doğum", 30],
        ["doctor-ymetin", "Yusuf Metin", "Uzm. Dr.", "Psikiyatri", 45],
        ["doctor-fatac", "Fatih Ataç", "Yrd. Doç. Dr.", "Üroloji", 30],
        ["doctor-haslan", "Hürbay Aslan", "Op. Dr.", "Genel Cerrahi", 30],
        ["doctor-fyildiz", "Fahreddin Yıldız", "Op. Dr.", "Kulak Burun Boğaz", 30],
        ["doctor-batac", "Büşra Hoşoğlu Ataç", "Uzm. Dr.", "Anestezi ve Reanimasyon", 60],
        ["doctor-rkhan", "Raja İmtiaz Khan", "Dr.", "Acil Tıp", 30]
    ].map(function (item, index) {
        return {
            id: item[0], fullName: item[1], title: item[2], specialty: item[3], username: "demo-dr-" + String(index + 1).padStart(2, "0"), active: true,
            workStart: "09:00", workEnd: "17:00", breakStart: "12:00", breakEnd: "13:00", slotStepMinutes: 15,
            workingDays: [1, 2, 3, 4, 5],
            appointmentTypes: [
                { id: item[0] + "-standard", name: "Muayene", minutes: item[4] },
                { id: item[0] + "-short", name: "Kısa kontrol", minutes: 15 },
                { id: item[0] + "-long", name: "Uzun değerlendirme", minutes: 120 }
            ]
        };
    });
    var settings = { moduleEnabled: true, publicEntryVisible: true, allowPatientRegistration: true, allowRecurringAppointments: false, holdDurationSeconds: 120, refreshIntervalSeconds: 15, bookingHorizonDays: 120, timeZone: "Europe/Istanbul" };
    var exceptions = [{ id: "exception-2026-republic", doctorId: "all", date: "2026-10-29", allDay: true, start: null, end: null, reason: "Cumhuriyet Bayramı", kind: "officialHoliday" }];
    var users = [{ id: "user-demo-admin", username: "demo-yonetici", displayName: "Demo Yöneticisi", role: "appointmentAdmin", mustChangePassword: false }].concat(doctors.map(function (doctor) {
        return { id: "user-" + doctor.username, username: doctor.username, displayName: doctor.fullName, role: "doctor", mustChangePassword: true };
    }));
    var currentUser = null;
    var holds = [];
    var appointments = [];
    var audit = [{ AtUtc: new Date().toISOString(), Action: "prototype-seeded", EntityType: "demo", EntityId: "static-public" }];

    function localIso(date) { return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0") + "T" + String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0") + ":00"; }
    function minutes(value) { var parts = String(value).split(":").map(Number); return parts[0] * 60 + parts[1]; }
    function timeValue(total) { return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0"); }
    function publicUser(user) { return user ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role, mustChangePassword: Boolean(user.mustChangePassword) } : null; }
    function response(payload, status) { return Promise.resolve(new Response(JSON.stringify(payload), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8" } })); }
    function error(message, status) { return response({ ok: false, error: message }, status || 400); }
    function requestBody(options) { try { return JSON.parse((options && options.body) || "{}"); } catch (ignore) { return {}; } }
    function doctorById(id) { return doctors.find(function (doctor) { return doctor.id === id; }); }
    function exceptionBlocks(doctor, date, start, end) { return exceptions.some(function (item) { return item.date === date && (item.doctorId === "all" || item.doctorId === doctor.id) && (item.allDay || start < minutes(item.end) && minutes(item.start) < end); }); }
    function slotPayload(doctorId, dateText, duration) {
        var doctor = doctorById(doctorId);
        if (!doctor) return { ok: false, error: "Doktor bulunamadı." };
        var date = new Date(dateText + "T12:00:00");
        var slots = [];
        for (var cursor = minutes(doctor.workStart), index = 0; cursor < minutes(doctor.workEnd); cursor += doctor.slotStepMinutes, index += 1) {
            var end = cursor + duration;
            var status = "available", label = "Müsait";
            if (exceptionBlocks(doctor, dateText, cursor, end)) { status = "exception"; label = "İstisnai gün/saat"; }
            else if (doctor.workingDays.indexOf(date.getDay()) < 0 || end > minutes(doctor.workEnd)) { status = "closed"; label = "Doktor çalışmıyor"; }
            else if (cursor < minutes(doctor.breakEnd) && minutes(doctor.breakStart) < end) { status = "closed"; label = "Mola"; }
            else if (index === 5 || index === 18) { status = "busy"; label = "Randevulu"; }
            else if (index === 9) { status = "held"; label = "Başka kullanıcı seçiyor"; }
            var start = dateText + "T" + timeValue(cursor) + ":00";
            var mine = holds.find(function (hold) { return hold.start === start && hold.doctorId === doctorId; });
            if (mine) { status = "mine"; label = "Sizin için tutuluyor"; }
            slots.push({ start: start, time: timeValue(cursor), status: status, label: label, selectable: status === "available" || status === "mine" });
        }
        return { ok: true, doctor: doctor, date: dateText, duration: duration, slots: slots };
    }
    function bootstrap() {
        var management = /yonetim\.html$/i.test(location.pathname);
        return { ok: true, prototype: true, revision: 1, hospitalNow: localIso(now), csrfToken: "static-demo", settings: settings, currentUser: management ? publicUser(users[0]) : publicUser(currentUser), doctors: doctors, exceptions: exceptions };
    }
    function adminSettings() {
        return { ok: true, currentUser: publicUser(users[0]), hospitalNow: localIso(now), settings: settings, doctors: doctors, exceptions: exceptions, users: users, appointments: appointments, audit: audit };
    }
    function appointmentView() { return appointments.map(function (item) { var copy = Object.assign({}, item); copy.canCancel = item.status === "confirmed"; return copy; }); }

    window.fetch = function (input, options) {
        var url = String(input && input.url || input || "");
        if (url.indexOf("api.ashx?action=") < 0) return nativeFetch(input, options);
        var action = url.split("api.ashx?action=")[1] || "";
        var actionName = action.split("&")[0];
        var params = new URLSearchParams(action.substring(action.indexOf("&") + 1));
        var body = requestBody(options);

        if (actionName === "bootstrap") return response(bootstrap());
        if (actionName === "slots") return response(slotPayload(params.get("doctorId"), params.get("date"), Number(params.get("duration"))));
        if (actionName === "register" || actionName === "login") {
            currentUser = { id: "demo-patient", username: body.username || "demo", displayName: body.displayName || "Demo Hasta", role: "patient", mustChangePassword: false };
            return response({ ok: true, currentUser: publicUser(currentUser), csrfToken: "static-demo" });
        }
        if (actionName === "logout") { currentUser = null; holds = []; return response({ ok: true, currentUser: null }); }
        if (actionName === "hold") {
            if (!currentUser) return error("Demo için önce sentetik bir hasta hesabı oluşturun.", 401);
            var hold = { id: "hold-" + Date.now(), userId: currentUser.id, doctorId: body.doctorId, start: body.start, duration: body.duration, expiresUtc: new Date(Date.now() + 120000).toISOString() };
            holds = [hold]; audit.unshift({ AtUtc: new Date().toISOString(), Action: "slot-held", EntityType: "hold", EntityId: hold.id });
            return response({ ok: true, hold: hold });
        }
        if (actionName === "release-hold") { holds = holds.filter(function (hold) { return hold.id !== body.id; }); return response({ ok: true }); }
        if (actionName === "book") {
            var selected = holds.find(function (hold) { return hold.id === body.holdId; });
            if (!selected) return error("Slot tutma süresi doldu.", 409);
            var doctor = doctorById(selected.doctorId);
            var appointment = { id: "appointment-" + Date.now(), patientId: currentUser.id, patientName: currentUser.displayName, doctorId: doctor.id, doctorName: (doctor.title ? doctor.title + " " : "") + doctor.fullName, start: selected.start, duration: selected.duration, status: "confirmed" };
            appointments.push(appointment); holds = []; audit.unshift({ AtUtc: new Date().toISOString(), Action: "appointment-booked", EntityType: "appointment", EntityId: appointment.id });
            return response({ ok: true, appointment: appointment });
        }
        if (actionName === "appointments") return response({ ok: true, appointments: appointmentView() });
        if (actionName === "cancel") { var found = appointments.find(function (item) { return item.id === body.id; }); if (found) found.status = "cancelledByPatient"; return response({ ok: true }); }
        if (actionName === "change-password") return response({ ok: true, currentUser: publicUser(currentUser) });
        if (actionName === "admin-settings") return response(adminSettings());
        if (actionName === "admin-save-settings") { Object.assign(settings, body); audit.unshift({ AtUtc: new Date().toISOString(), Action: "settings-updated", EntityType: "settings", EntityId: "static-demo" }); return response({ ok: true }); }
        if (actionName === "admin-save-doctor") { var target = doctorById(body.id); if (target) Object.assign(target, body); audit.unshift({ AtUtc: new Date().toISOString(), Action: "doctor-schedule-updated", EntityType: "doctor", EntityId: body.id }); return response({ ok: true }); }
        if (actionName === "admin-add-exception") { var item = Object.assign({ id: "exception-" + Date.now() }, body); exceptions.push(item); audit.unshift({ AtUtc: new Date().toISOString(), Action: "exception-added", EntityType: "exception", EntityId: item.id }); return response({ ok: true }); }
        if (actionName === "admin-delete-exception") { exceptions = exceptions.filter(function (item) { return item.id !== body.id; }); return response({ ok: true }); }
        if (actionName === "admin-reset-password") return error("Statik kamu demosunda parola sıfırlama kapalıdır.", 403);
        return error("Bu işlem statik müşteri demosunda kullanılamıyor.", 404);
    };
}());
