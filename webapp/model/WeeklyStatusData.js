sap.ui.define([
    "com/mitsu/monitorasistencia/model/periodHelper"
], function (periodHelper) {
    "use strict";

    var ENTITY_SET = "WeeklyInformationSet";
    var EMPTY_DATE = "0000-00-00";
    var DAY_FIELDS = ["Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado", "Domingo"];
    var FIELDS = ["PersonalNumber", "Semana", "Ejercicio", "Fecha_carga", "Fecha_modificacion"]
        .concat(DAY_FIELDS);

    function text(value) {
        return value == null ? "" : String(value).trim();
    }

    function getPeriod(date) {
        var isoDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        isoDate.setUTCDate(isoDate.getUTCDate() + 4 - (isoDate.getUTCDay() || 7));
        var year = isoDate.getUTCFullYear();
        var start = Date.UTC(year, 0, 1);
        var week = Math.ceil(((isoDate.getTime() - start) / 86400000 + 1) / 7);
        return { Ejercicio: String(year), Semana: "SEMANA " + week };
    }

    function weekNumber(week) {
        var match = /^(?:SEMANA\s+)?(\d{1,2})$/i.exec(text(week));
        var number = match ? Number(match[1]) : 0;
        return number >= 1 && number <= 53 ? number : 0;
    }

    function periodKey(row) {
        return text(row.Ejercicio) + String(weekNumber(row.Semana)).padStart(2, "0");
    }

    function recordKey(row) {
        return JSON.stringify([text(row.PersonalNumber), periodKey(row)]);
    }

    function createRecord(weeklyEvent, periodRow) {
        if (periodRow && /^\d{4}$/.test(text(periodRow.Ejercicio)) && weekNumber(periodRow.Semana)) {
            return { PersonalNumber: "", Semana: text(periodRow.Semana), Ejercicio: text(periodRow.Ejercicio) };
        }
        var referenceDate = new Date();
        if (weeklyEvent === "SIGUIENTE") {
            referenceDate.setDate(referenceDate.getDate() + 7);
        }
        return Object.assign({ PersonalNumber: "" }, getPeriod(referenceDate));
    }

    function sapDate(value, fallback, label) {
        if (!value) { return fallback; }
        if (value === EMPTY_DATE || value === "00000000") { return EMPTY_DATE; }
        var parts = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value);
        if (parts) {
            var iso = parts.slice(1).join("-");
            var date = new Date(iso + "T00:00:00Z");
            if (!isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso) {
                return iso;
            }
        }
        throw new Error(label + "usa una fecha válida en formato AAAA-MM-DD.");
    }

    function prepareRows(rows, editing, defaultPeriod) {
        if (!rows.length) {
            throw new Error("Agrega al menos un registro semanal.");
        }
        var now = new Date();
        var today = periodHelper.toKey(now);
        var defaults = defaultPeriod || getPeriod(now);
        var keys = new Set();

        return rows.map(function (row, index) {
            var payload = FIELDS.reduce(function (result, field) {
                var value = row[field];
                result[field] = editing && value != null ? value : text(value);
                return result;
            }, { Evento: editing ? "UPDATE" : "CREATE" });
            var label = "Fila " + (row.__excelRow || index + 2) + ": ";
            if (!text(payload.PersonalNumber)) {
                throw new Error(label + "falta la nómina.");
            }
            if (!editing) {
                // Admitir también las plantillas anteriores con semana AAAASS.
                if (/^\d{6}$/.test(payload.Semana) &&
                    (!payload.Ejercicio || payload.Ejercicio === payload.Semana.slice(0, 4))) {
                    payload.Ejercicio = payload.Semana.slice(0, 4);
                    payload.Semana = payload.Semana.slice(4);
                }
                payload.Ejercicio = payload.Ejercicio || defaults.Ejercicio;
                payload.Semana = payload.Semana || defaults.Semana;
            }
            var week = weekNumber(payload.Semana);
            if (!/^\d{4}$/.test(text(payload.Ejercicio)) || !week) {
                throw new Error(label + "usa un ejercicio de cuatro dígitos y una semana del 01 al 53.");
            }
            if (!editing) {
                payload.Semana = "SEMANA " + week;
                payload.Fecha_carga = sapDate(payload.Fecha_carga, today, label);
                payload.Fecha_modificacion = sapDate(payload.Fecha_modificacion, EMPTY_DATE, label);
            }
            payload.StatusRequest = editing ? row.StatusRequest ?? "" : "";
            payload.Message = editing ? row.Message ?? "" : "";

            var key = recordKey(payload);
            if (keys.has(key)) {
                throw new Error(label + "la nómina y el periodo están repetidos.");
            }
            keys.add(key);
            return payload;
        });
    }

    function read(api, weeklyEvent) {
        return api.getWeeklyStatus(ENTITY_SET, weeklyEvent);
    }

    function save(api, payload) {
        return api.saveWeeklyStatus(ENTITY_SET, payload);
    }

    return {
        entitySet: ENTITY_SET,
        fields: FIELDS,
        dayFields: DAY_FIELDS,
        createRecord: createRecord,
        periodKey: periodKey,
        prepareRows: prepareRows,
        read: read,
        save: save
    };
});
