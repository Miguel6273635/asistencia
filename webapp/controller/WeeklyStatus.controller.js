sap.ui.define([
    "com/mitsu/monitorasistencia/controller/Users.controller",
    "com/mitsu/monitorasistencia/model/AttendanceApi",
    "com/mitsu/monitorasistencia/model/WeeklyStatusData",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (UsersController, AttendanceApi, WeeklyStatusData, MessageBox, MessageToast) {
    "use strict";

    var WEEKLY_UPLOAD_HEADERS = {
        "ejercicio": "Ejercicio",
        "fecha_carga": "Fecha_carga",
        "fecha de carga": "Fecha_carga",
        "fecha_modificacion": "Fecha_modificacion",
        "fecha de modificacion": "Fecha_modificacion"
    };

    function text(value) {
        return value == null ? "" : String(value).trim();
    }

    return UsersController.extend("com.mitsu.monitorasistencia.controller.WeeklyStatus", {
        onInit: function () {
            this._initializeUsersModel(AttendanceApi.forWeeklyStatus());

            var model = this.getModel("view");
            model.setProperty("/weeklyAllRows", []);
            model.setProperty("/weeklyRows", []);
            model.setProperty("/weeklyBusy", false);
            model.setProperty("/weeklyEditBusy", false);
            model.setProperty("/weeklyLoadError", "");
            model.setProperty("/weeklyEmptyText", "Consultando los estatus en SAP…");
            model.setProperty("/weeklySearch", "");
            model.setProperty("/weeklyEvent", "ACTUAL");
            model.setProperty("/weeklyIsCreate", false);
            model.setProperty("/weeklyDialogTitle", "Modificar estatus semanal");
            model.setProperty("/editWeekly", {});

            this.getRouter().getRoute("weeklyStatus").attachPatternMatched(this._loadWeeklyRows, this);
        },

        onExit: function () {
            this._weeklyRequestId += 1;
            this.getRouter().getRoute("weeklyStatus").detachPatternMatched(this._loadWeeklyRows, this);
        },

        _loadWeeklyRows: async function () {
            var model = this.getModel("view");
            var requestId = this._weeklyRequestId = (this._weeklyRequestId || 0) + 1;
            var weeklyEvent = model.getProperty("/weeklyEvent");
            model.setProperty("/weeklyBusy", true);
            model.setProperty("/weeklyLoadError", "");
            model.setProperty("/weeklyEmptyText", "Consultando los estatus en SAP…");
            model.setProperty("/weeklyAllRows", []);
            model.setProperty("/weeklyRows", []);

            try {
                var rows = await WeeklyStatusData.read(this._attendanceApi, weeklyEvent);
                if (requestId !== this._weeklyRequestId) { return; }

                var employees = this.getModel("attendance").getProperty("/employees") || [];
                var names = new Map(employees.map(function (employee) {
                    return [text(employee.PersonnelNumber || employee.number), employee.name];
                }));
                var displayRows = rows.map(function (source) {
                    return Object.assign({}, source, {
                        FullName: source.FullName || names.get(text(source.PersonalNumber)) || ""
                    });
                }).sort(function (left, right) {
                    return WeeklyStatusData.periodKey(right).localeCompare(WeeklyStatusData.periodKey(left)) ||
                        text(left.PersonalNumber).localeCompare(text(right.PersonalNumber));
                });
                model.setProperty("/weeklyAllRows", displayRows);
                this._applyWeeklySearch();
            } catch (error) {
                if (requestId === this._weeklyRequestId) {
                    model.setProperty("/weeklyLoadError", "No fue posible consultar los estatus semanales. " + error.message);
                    model.setProperty("/weeklyEmptyText", "Consulta de SAP no disponible.");
                }
            } finally {
                if (requestId === this._weeklyRequestId) {
                    model.setProperty("/weeklyBusy", false);
                }
            }
        },

        _applyWeeklySearch: function () {
            var model = this.getModel("view");
            var search = text(model.getProperty("/weeklySearch")).toLowerCase();
            var allRows = model.getProperty("/weeklyAllRows");
            var rows = allRows.filter(function (row) {
                var haystack = [row.PersonalNumber, row.FullName].concat(
                    WeeklyStatusData.dayFields.map(function (field) { return row[field]; })
                ).join(" ").toLowerCase();
                return !search || haystack.includes(search);
            });
            model.setProperty("/weeklyRows", rows);
            if (!model.getProperty("/weeklyLoadError")) {
                model.setProperty("/weeklyEmptyText", allRows.length
                    ? "No hay estatus que coincidan con la búsqueda."
                    : "SAP no devolvió estatus para la semana seleccionada.");
            }
        },

        onWeeklySearch: function (event) {
            this.getModel("view").setProperty("/weeklySearch", event.getParameter("newValue"));
            this._applyWeeklySearch();
        },

        onWeeklyPeriodChange: function (event) {
            this.getModel("view").setProperty("/weeklyEvent", event.getParameter("item").getKey());
            return this._loadWeeklyRows();
        },

        onRefreshWeeklyStatus: function () {
            return this._loadWeeklyRows();
        },

        _openWeeklyDialog: function (record, creating) {
            var model = this.getModel("view");
            model.setProperty("/weeklyIsCreate", creating);
            model.setProperty("/weeklyDialogTitle", creating ? "Capturar estatus semanal" : "Modificar estatus semanal");
            model.setProperty("/editWeekly", Object.assign({}, record));
            this.byId("weeklyStatusEditDialog").open();
        },

        _createWeeklyRecord: function () {
            var model = this.getModel("view");
            return WeeklyStatusData.createRecord(model.getProperty("/weeklyEvent"), model.getProperty("/weeklyAllRows")[0]);
        },

        onOpenWeeklySingle: function () {
            this._openWeeklyDialog(this._createWeeklyRecord(), true);
        },

        onOpenWeeklyUpload: function () {
            var model = this.getModel("view");
            var period = this._createWeeklyRecord();
            model.setProperty("/uploadWeeklyPeriod", period);
            this._openUploadDialog("WEEKLY", {
                title: "Carga semanal de usuarios",
                description: "Periodo para campos vacíos en el Excel: " +
                    period.Semana.toLowerCase() + " de " + period.Ejercicio + ".",
                fieldsText: "Nómina · Semana · Ejercicio · Fechas · Lunes a domingo",
                placeholder: "Selecciona el Excel con la nómina y los valores diarios",
                sendText: "Enviar carga semanal",
                entitySet: WeeklyStatusData.entitySet
            });
        },

        _fieldsForOperation: function () {
            return WeeklyStatusData.fields;
        },

        _requiredUploadHeaders: function () {
            return ["PersonalNumber"];
        },

        _uploadHeaderField: function (header, operation) {
            return WEEKLY_UPLOAD_HEADERS[header] || UsersController.prototype._uploadHeaderField.call(this, header, operation);
        },

        _uploadCellValue: function (field, value) {
            if (field === "Fecha_carga" || field === "Fecha_modificacion") {
                return /^\d{8}$/.test(text(value)) ? text(value) : this._formatDate(value) || text(value);
            }
            return UsersController.prototype._uploadCellValue.call(this, field, value);
        },

        _buildPayload: function (rows) {
            return WeeklyStatusData.prepareRows(rows, false, this.getModel("view").getProperty("/uploadWeeklyPeriod"));
        },

        _formatUploadPreview: function (payload) {
            var preview = payload.map(function (row) {
                return WeeklyStatusData.fields.reduce(function (result, field) {
                    result[field] = row[field];
                    return result;
                }, {});
            });
            return JSON.stringify(preview, null, 2);
        },

        _uploadColumnLabel: function (field) {
            return field;
        },

        _exampleRowForOperation: function () {
            var period = this.getModel("view").getProperty("/uploadWeeklyPeriod");
            var example = Object.assign({}, period || WeeklyStatusData.createRecord(), {
                PersonalNumber: "99000007",
                Lunes: "Home Office",
                Martes: "Vacaciones",
                Miercoles: "Sancionado",
                Jueves: "Viaje de negocios",
                Viernes: "Viaje de negocios",
                Sabado: "Incapacidad",
                Domingo: "Cumpleaños"
            });
            return WeeklyStatusData.fields.map(function (field) { return example[field] || ""; });
        },

        onOpenWeeklyEdit: function (event) {
            var context = event.getSource().getBindingContext("view");
            var source = context && context.getObject();
            if (!source) { return; }

            MessageBox.warning("Vas a modificar los estatus semanales de la nómina " + source.PersonalNumber + ".", {
                title: "Advertencia de modificación",
                actions: ["Continuar", MessageBox.Action.CANCEL],
                emphasizedAction: "Continuar",
                onClose: function (action) {
                    if (action === "Continuar") {
                        this._openWeeklyDialog(source, false);
                    }
                }.bind(this)
            });
        },

        onSubmitWeeklyStatus: function () {
            var model = this.getModel("view");
            if (model.getProperty("/weeklyEditBusy")) { return; }

            var record = model.getProperty("/editWeekly");
            if (!text(record.Semana) || !text(record.Ejercicio)) {
                MessageBox.error("Indica la semana y el ejercicio.");
                return;
            }
            var payload;
            try {
                payload = WeeklyStatusData.prepareRows([record], !model.getProperty("/weeklyIsCreate"));
            } catch (error) {
                MessageBox.error("No se pueden guardar los estatus. " + error.message);
                return;
            }

            var row = payload[0];
            this._confirmWeeklySave(payload, "weeklyStatusEditDialog", "/weeklyEditBusy",
                "Nómina " + row.PersonalNumber + ", " + text(row.Semana).toLowerCase() + " de " + row.Ejercicio + ".");
        },

        onSubmitEmployeeUpload: function () {
            var model = this.getModel("view");
            if (model.getProperty("/uploadBusy")) { return; }

            var payload;
            try {
                payload = this._buildPayload(model.getProperty("/uploadRows") || [], "WEEKLY");
            } catch (error) {
                MessageBox.error("No se puede enviar la carga semanal. " + error.message);
                return;
            }
            this._confirmWeeklySave(payload, "employeeUploadDialog", "/uploadBusy",
                "Se crearán " + payload.length + " registros del Excel.");
        },

        _confirmWeeklySave: function (payload, dialogId, busyPath, detail) {
            var destination = " Los cambios se enviarán a SAP y pueden reemplazar estatus existentes.";
            var saveAction = "Guardar cambios";
            MessageBox.warning(detail + destination, {
                title: "Confirmar cambios",
                actions: [saveAction, MessageBox.Action.CANCEL],
                emphasizedAction: saveAction,
                onClose: function (action) {
                    if (action === saveAction) {
                        return this._saveWeeklyRows(payload, dialogId, busyPath);
                    }
                }.bind(this)
            });
        },

        _saveWeeklyRows: async function (payload, dialogId, busyPath) {
            var model = this.getModel("view");
            if (model.getProperty(busyPath)) { return; }

            var saved = 0;
            model.setProperty(busyPath, true);
            try {
                for (var row of payload) {
                    await WeeklyStatusData.save(this._attendanceApi, row);
                    saved += 1;
                }
                this.byId(dialogId).close();
                MessageToast.show(saved + " registro(s) guardados.");
            } catch (error) {
                if (dialogId === "employeeUploadDialog" && saved) {
                    var pending = payload.slice(saved);
                    model.setProperty("/uploadRows", pending);
                    model.setProperty("/uploadJson", this._formatUploadPreview(pending, "WEEKLY"));
                    model.setProperty("/uploadRowCount", pending.length);
                }
                MessageBox.error("Se guardaron " + saved + " de " + payload.length + " registros.", {
                    details: error.message
                });
            } finally {
                model.setProperty(busyPath, false);
                if (saved) {
                    await this._loadWeeklyRows();
                }
            }
        },

        onCloseWeeklyStatusEdit: function () {
            if (!this.getModel("view").getProperty("/weeklyEditBusy")) {
                this.byId("weeklyStatusEditDialog").close();
            }
        },

        _scrollWeeklyTable: function (delta) {
            var domRef = this.byId("weeklyStatusTableScroll").getDomRef();
            var scroller = domRef && (domRef.querySelector(".sapMScrollContScroll") || domRef);
            if (scroller) {
                scroller.scrollBy({ left: delta, behavior: "smooth" });
            }
        },

        onScrollWeeklyLeft: function () {
            this._scrollWeeklyTable(-620);
        },

        onScrollWeeklyRight: function () {
            this._scrollWeeklyTable(620);
        },

        formatWeeklyDate: function (value) {
            var date = text(value);
            if (!date || date === "0000-00-00" || date === "00000000") { return "—"; }

            var odataDate = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(date);
            if (odataDate) {
                var parsedDate = new Date(Number(odataDate[1]));
                if (!isNaN(parsedDate.getTime())) {
                    date = parsedDate.toISOString();
                }
            }

            var parts = /^(\d{4})-?(\d{2})-?(\d{2})(?:$|T)/.exec(date);
            return parts ? parts[3] + "/" + parts[2] + "/" + parts[1] : date;
        },

        onNavUsers: function () {
            this.navTo("users");
        }
    });
});
