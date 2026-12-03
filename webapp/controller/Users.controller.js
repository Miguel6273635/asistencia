/* global Promise */
sap.ui.define([
    "com/mitsu/monitorasistencia/controller/BaseController",
    "com/mitsu/monitorasistencia/model/formatter",
    "com/mitsu/monitorasistencia/model/AttendanceApi",
    "com/mitsu/monitorasistencia/model/Diagnostics",
    "sap/ui/model/json/JSONModel",
    "sap/ui/dom/includeScript",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (BaseController, formatter, AttendanceApi, Diagnostics, JSONModel, includeScript, MessageBox, MessageToast) {
    "use strict";

    var XLSX = null;
    var XLSX_SCRIPT_ID = "mitsu-monitor-xlsx-runtime";

    function hasXlsxApi(candidate) {
        return Boolean(
            candidate && candidate.read && candidate.writeFile && candidate.utils
        );
    }

    function getBrowserXlsx() {
        var candidate = window.XLSX;
        var initializeLibrary = Reflect.get(window, "make_xlsx_lib");

        if (!hasXlsxApi(candidate) && typeof initializeLibrary === "function") {
            candidate = candidate || {};
            initializeLibrary(candidate);
        }
        return candidate;
    }

    var ITEM_FIELDS = [
        "PersonnelNumber", "HireDate", "Position", "PersonnelArea", "EmployeeGroup",
        "EmployeeSubgroup", "FirstName", "LastName", "BirthDate", "Language",
        "BirthCountry", "Gender", "PersonnelSubarea", "AttendanceChannel", "Zone",
        "City", "Region", "Municipality", "Country", "ResidenceType", "Schedule", "Email"
    ];
    var CREATE_ITEM_FIELDS = ITEM_FIELDS.flatMap(function (field) {
        return field === "LastName" ? [field, "SecondLastName"] : [field];
    });
    var UPDATE_ITEM_FIELDS = [
        "PersonnelNumber", "Position", "PersonnelSubarea", "Zone",
        "Schedule"
    ];
    var WEEKLY_LOAD_ENTITY_SET = "WeeklyLoadHeadSet";
    var WEEKLY_DAY_FIELDS = ["Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado", "Domingo"];
    var WEEKLY_ITEM_FIELDS = ["PersonalNumber", "Semana"].concat(WEEKLY_DAY_FIELDS);
    var UPLOAD_CONFIGURATION = {
        CREATE: {
            title: "Creación masiva de usuarios",
            description: "Usa la plantilla de alta. Captura el segundo apellido cuando corresponda.",
            fieldsText: CREATE_ITEM_FIELDS.length + " columnas, incluido Segundo apellido",
            placeholder: "Selecciona el Excel completo de nuevos usuarios",
            sendText: "Crear usuarios",
            entitySet: "EmployeeUploadRequestSet"
        },
        UPDATE: {
            title: "Modificación masiva de usuarios",
            description: "La modificación utiliza únicamente nómina, puesto de trabajo, zona, base y horario.",
            fieldsText: "Nómina · Puesto de trabajo · Zona · Base · Horario",
            placeholder: "Selecciona el Excel con los campos que se modificarán",
            sendText: "Modificar usuarios",
            entitySet: "EmployeeUploadRequestSet"
        },
        WEEKLY: {
            title: "Carga semanal de usuarios",
            description: "La carga semanal genera una cabecera independiente por usuario. Solo PersonalNumber es obligatorio; Semana y los estatus diarios pueden quedar vacíos.",
            fieldsText: "PersonalNumber · Semana · Lunes · Martes · Miércoles · Jueves · Viernes · Sábado · Domingo",
            placeholder: "Selecciona el Excel con la nómina y los valores diarios",
            sendText: "Enviar carga semanal",
            entitySet: WEEKLY_LOAD_ENTITY_SET
        }
    };
    var FIELD_LABELS = {
        PersonalNumber: "Nómina",
        PersonnelNumber: "Número de personal",
        HireDate: "Fecha de contratación",
        Position: "Puesto de trabajo",
        PersonnelArea: "División de personal",
        EmployeeGroup: "Grupo de personal",
        EmployeeSubgroup: "Área de personal",
        FirstName: "Nombre",
        LastName: "Apellido",
        SecondLastName: "Segundo apellido",
        BirthDate: "Fecha de nacimiento",
        Language: "Idioma",
        BirthCountry: "País de nacimiento",
        Gender: "Sexo",
        PersonnelSubarea: "Base",
        AttendanceChannel: "Canal de marcaje",
        Zone: "Zona",
        City: "Localidad",
        Region: "Estado / región",
        Municipality: "Municipio",
        Country: "País domicilio",
        ResidenceType: "Tipo de vivienda",
        Schedule: "Horario",
        Email: "Correo electrónico"
    };
    var HEADER_MAP = {
        "personalnumber": "PersonnelNumber",
        "personnelnumber": "PersonnelNumber",
        "numero de personal": "PersonnelNumber",
        "numero de nomina": "PersonnelNumber",
        "nomina": "PersonnelNumber",
        "fecha de contratacion": "HireDate",
        "posicion": "Position",
        "puesto de trabajo": "Position",
        "division de personal": "PersonnelArea",
        "grupo de personal": "EmployeeGroup",
        "area de personal": "EmployeeSubgroup",
        "nombre": "FirstName",
        "apellido": "LastName",
        "segundo apellido": "SecondLastName",
        "apellido materno": "SecondLastName",
        "secondlastname": "SecondLastName",
        "fecha de nacimiento": "BirthDate",
        "idioma": "Language",
        "pais de nacimiento": "BirthCountry",
        "sexo": "Gender",
        "base / subdivision de personal": "PersonnelSubarea",
        "base": "PersonnelSubarea",
        "canal de marcaje": "AttendanceChannel",
        "zona": "Zone",
        "localidad": "City",
        "estado / region": "Region",
        "municipio": "Municipality",
        "pais domicilio": "Country",
        "tipo de vivienda": "ResidenceType",
        "horario": "Schedule",
        "correo electronico": "Email",
        "semana": "Semana",
        "lunes": "Lunes",
        "martes": "Martes",
        "miercoles": "Miercoles",
        "jueves": "Jueves",
        "viernes": "Viernes",
        "sabado": "Sabado",
        "domingo": "Domingo"
    };

    function cleanText(value) {
        return value === null || value === undefined ? "" : String(value).trim();
    }

    function normalizeHeader(value) {
        return cleanText(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
    }

    function pad(value, length) {
        return String(value).padStart(length, "0");
    }

    function currentWeeklyLoadCode() {
        var today = new Date();
        var thursday = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
        thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
        var year = thursday.getUTCFullYear();
        var week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
        return String(year) + pad(week, 2);
    }

    return BaseController.extend("com.mitsu.monitorasistencia.controller.Users", {
        formatter: formatter,

        onInit: function () {
            this._initializeUsersModel();
            this.getModel("view").setProperty("/weeklySingleBusy", false);
            this.getRouter().getRoute("users").attachPatternMatched(this._onRouteMatched, this);
        },

        _initializeUsersModel: function (api) {
            this.setModel(new JSONModel({
                allEmployees: [], employees: [], search: "", status: "all", scheduleId: "",
                uploadEntitySet: "EmployeeUploadRequestSet", uploadOperation: "CREATE",
                uploadProcessingMode: "", uploadBusy: false, uploadFileName: "",
                uploadRows: [], uploadRowCount: 0, uploadJson: "", editBusy: false,
                uploadDialogTitle: UPLOAD_CONFIGURATION.CREATE.title,
                uploadDescription: UPLOAD_CONFIGURATION.CREATE.description,
                uploadFieldsText: UPLOAD_CONFIGURATION.CREATE.fieldsText,
                uploadPlaceholder: UPLOAD_CONFIGURATION.CREATE.placeholder,
                uploadSendText: UPLOAD_CONFIGURATION.CREATE.sendText,
                editEmployee: this._emptyEmployee(),
                stats: { total: 0, active: 0, inactive: 0, centers: 0 }
            }), "view");
            this._attendanceApi = api || new AttendanceApi();
        },

        _onRouteMatched: function () {
            this.getModel("attendance").dataLoaded().then(this._loadUsers.bind(this));
        },

        _loadUsers: function () {
            var attendance = this.getModel("attendance");
            var employees = attendance.getProperty("/employees") || [];
            var schedules = attendance.getProperty("/schedules") || [];
            var scheduleMap = schedules.reduce(function (result, schedule) {
                result[schedule.id] = schedule;
                return result;
            }, {});
            employees.forEach(function (employee) {
                var schedule = scheduleMap[employee.scheduleId] || {};
                employee.scheduleName = schedule.name || employee.scheduleName || "Sin horario asignado";
                employee.scheduleCode = employee.scheduleCode || schedule.code || employee.Schedule || "";
                employee.scheduleDescription = schedule.shortDescription || employee.scheduleDescription || employee.shift || "Pendiente de asignación";
            });
            this.getModel("view").setProperty("/allEmployees", employees);
            Diagnostics.filters("Usuarios", "DATA-LOADED", { total: employees.length, employees: employees });
            this._applyFilters();
        },

        _applyFilters: function () {
            var model = this.getModel("view");
            var search = cleanText(model.getProperty("/search")).toLowerCase();
            var status = model.getProperty("/status");
            var scheduleId = model.getProperty("/scheduleId") || "";
            var employees = model.getProperty("/allEmployees") || [];
            var filtered = employees.filter(function (employee) {
                var statusMatches = status === "all" || (status === "active" && employee.active) || (status === "inactive" && !employee.active);
                var scheduleMatches = !scheduleId || employee.scheduleId === scheduleId;
                var haystack = [employee.name, employee.number, employee.email, employee.center, employee.scheduleName,
                    employee.scheduleDescription, employee.position, employee.zone].join(" ").toLowerCase();
                return statusMatches && scheduleMatches && (!search || haystack.includes(search));
            });
            var sapSummary = this.getModel("attendance").getProperty("/employeeSummary") || {};
            var centers = Array.from(new Set(employees.map(function (employee) { return employee.centerId; }).filter(Boolean)));
            model.setProperty("/employees", filtered);
            model.setProperty("/stats", {
                total: Number(sapSummary.total) || employees.length,
                active: Number(sapSummary.active) || employees.filter(function (employee) { return employee.active; }).length,
                inactive: Number(sapSummary.inactive) || employees.filter(function (employee) { return !employee.active; }).length,
                centers: Number(sapSummary.centers) || centers.length
            });
            Diagnostics.filters("Usuarios", "APPLIED", {
                search: search, status: status, scheduleId: scheduleId,
                sourceRows: employees.length, resultRows: filtered.length
            });
        },

        onSearch: function (event) {
            this.getModel("view").setProperty("/search", event.getParameter("newValue"));
            this._applyFilters();
        },

        onFilterChange: function () { this._applyFilters(); },

        onToggleUserStatus: function () {
            MessageToast.show("La baja lógica requiere un EntitySet de actualización confirmado por SAP.");
        },

        _requestId: function () {
            var now = new Date();
            return now.getFullYear() + pad(now.getMonth() + 1, 2) + pad(now.getDate(), 2) + "-" +
                pad(now.getHours(), 2) + pad(now.getMinutes(), 2) + pad(now.getSeconds(), 2);
        },

        _emptyEmployee: function () {
            return ITEM_FIELDS.reduce(function (result, field) {
                result[field] = "";
                return result;
            }, {});
        },

        _fieldsForOperation: function (operation) {
            if (operation === "UPDATE") {
                return UPDATE_ITEM_FIELDS;
            }
            if (operation === "WEEKLY") {
                return WEEKLY_ITEM_FIELDS;
            }
            return CREATE_ITEM_FIELDS;
        },

        _requiredFieldsForOperation: function (operation) {
            if (operation === "UPDATE") {
                return UPDATE_ITEM_FIELDS;
            }
            if (operation === "WEEKLY") {
                return ["PersonalNumber"];
            }
            return ITEM_FIELDS;
        },

        _ensureXlsx: function () {
            if (!hasXlsxApi(XLSX)) {
                XLSX = getBrowserXlsx();
            }
            if (hasXlsxApi(XLSX)) {
                return Promise.resolve(XLSX);
            }
            if (!this._xlsxPromise) {
                var libraryResource =
                    "com/mitsu/monitorasistencia/thirdparty/xlsx.full.min.js";
                var libraryUrl = sap.ui.require.toUrl(libraryResource);
                var manifest = this.getOwnerComponent().getManifest();
                var applicationVersion = manifest["sap.app"] &&
                    manifest["sap.app"].applicationVersion &&
                    manifest["sap.app"].applicationVersion.version;

                if (applicationVersion) {
                    libraryUrl += "?version=" + encodeURIComponent(
                        applicationVersion
                    );
                }

                this._xlsxPromise = includeScript({
                    url: libraryUrl,
                    id: XLSX_SCRIPT_ID
                }).then(function () {
                    XLSX = getBrowserXlsx();
                    if (!hasXlsxApi(XLSX)) {
                        throw new Error(
                            "La biblioteca local de Excel no expuso la API XLSX esperada."
                        );
                    }
                    Diagnostics.upload("XLSX-READY", {
                        source: "local:thirdparty/xlsx.full.min.js",
                        version: XLSX.version || "sin versión"
                    });
                    return XLSX;
                }, function () {
                    throw new Error(
                        "No se pudo cargar la biblioteca local de Excel desde " +
                        libraryUrl + "."
                    );
                });
            }
            return this._xlsxPromise.catch(function (error) {
                this._xlsxPromise = null;
                throw error;
            }.bind(this));
        },

        _formatDate: function (value) {
            var text = cleanText(value);
            if (/^\d{8}$/.test(text)) { return text; }

            var date;
            if (value instanceof Date && !isNaN(value.getTime())) {
                date = value;
            } else if (typeof value === "number" && XLSX && XLSX.SSF) {
                var parsed = XLSX.SSF.parse_date_code(value);
                if (parsed) { date = new Date(parsed.y, parsed.m - 1, parsed.d); }
            } else {
                var match = text.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
                if (match) { return match[3] + pad(match[2], 2) + pad(match[1], 2); }
                match = text.match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})$/);
                if (match) { return match[1] + pad(match[2], 2) + pad(match[3], 2); }
            }
            return date ? date.getFullYear() + pad(date.getMonth() + 1, 2) + pad(date.getDate(), 2) : "";
        },

        _uploadHeaderField: function (header, operation) {
            var field = HEADER_MAP[header] || "";
            return operation === "WEEKLY" && field === "PersonnelNumber" ? "PersonalNumber" : field;
        },

        _uploadCellValue: function (field, value) {
            return field === "HireDate" || field === "BirthDate" ? this._formatDate(value) : cleanText(value);
        },

        _requiredUploadHeaders: function (operation) {
            return operation === "WEEKLY" ? ["PersonalNumber"].concat(WEEKLY_DAY_FIELDS) :
                this._requiredFieldsForOperation(operation);
        },

        _readWorkbook: function (arrayBuffer, file, operation) {
            if (!XLSX || !XLSX.read) {
                throw new Error("No se cargó el módulo XLSX. Revisa ui5-tooling-modules y vuelve a compilar.");
            }
            var workbook = XLSX.read(arrayBuffer, { type: "array", cellDates: true });
            Diagnostics.upload("WORKBOOK", { file: file.name, sheets: workbook.SheetNames });
            var sheetName = workbook.SheetNames.indexOf("Layout_Carga") >= 0 ? "Layout_Carga" : workbook.SheetNames[0];
            var matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: true, defval: "" });
            var headerIndex = matrix.findIndex(function (row) {
                return Array.isArray(row) && row.some(function (cell) {
                    return HEADER_MAP[normalizeHeader(cell)] === "PersonnelNumber";
                });
            });
            if (headerIndex < 0) {
                throw new Error("No se encontró la columna 'Número de personal' o 'Nómina'.");
            }
            var mappedHeaders = matrix[headerIndex].map(normalizeHeader).map(function (header) {
                return this._uploadHeaderField(header, operation);
            }, this);
            var expectedFields = this._requiredUploadHeaders(operation);
            var missingHeaders = expectedFields.filter(function (field) {
                return mappedHeaders.indexOf(field) < 0;
            });
            if (missingHeaders.length) {
                throw new Error(
                    "Faltan columnas obligatorias: " +
                    missingHeaders.map(function (field) {
                        return FIELD_LABELS[field] || field;
                    }).join(", ") + "."
                );
            }
            Diagnostics.upload("HEADERS", { source: matrix[headerIndex], mapped: mappedHeaders });
            var rows = matrix.slice(headerIndex + 1).filter(function (row) {
                return Array.isArray(row) && row.some(function (cell) { return cleanText(cell); });
            }).map(function (row, rowIndex) {
                var item = {};
                mappedHeaders.forEach(function (field, columnIndex) {
                    if (field) {
                        item[field] = this._uploadCellValue(field, row[columnIndex]);
                    }
                }, this);
                item.__excelRow = headerIndex + rowIndex + 2;
                return item;
            }, this);
            Diagnostics.upload("PARSED-ROWS", { count: rows.length, rows: rows });
            return rows;
        },

        _openUploadDialog: function (operation, configuration) {
            var model = this.getModel("view");
            configuration = configuration || UPLOAD_CONFIGURATION[operation] ||
                UPLOAD_CONFIGURATION.CREATE;

            model.setProperty("/uploadOperation", operation);
            model.setProperty("/uploadDialogTitle", configuration.title);
            model.setProperty("/uploadDescription", configuration.description);
            model.setProperty("/uploadFieldsText", configuration.fieldsText);
            model.setProperty("/uploadPlaceholder", configuration.placeholder);
            model.setProperty("/uploadSendText", configuration.sendText);
            model.setProperty("/uploadEntitySet", configuration.entitySet);
            model.setProperty("/uploadFileName", "");
            model.setProperty("/uploadRows", []);
            model.setProperty("/uploadRowCount", 0);
            model.setProperty("/uploadJson", "");
            this.byId("employeeExcelUploader").clear();
            this.byId("employeeUploadDialog").open();
        },

        onOpenUploadDialog: function () {
            this._openUploadDialog("CREATE");
        },

        onOpenCreateUpload: function () {
            this._openUploadDialog("CREATE");
        },

        onOpenUpdateUpload: function () {
            this._openUploadDialog("UPDATE");
        },

        onOpenWeeklyUpload: function () {
            this._openUploadDialog("WEEKLY");
        },

        onOpenWeeklySingle: function () {
            var draft = { PersonalNumber: "", Semana: currentWeeklyLoadCode() };
            WEEKLY_DAY_FIELDS.forEach(function (field) { draft[field] = ""; });
            this.getModel("view").setProperty("/weeklySingle", draft);
            this.byId("weeklySingleDialog").open();
        },

        onCloseWeeklySingle: function () {
            if (!this.getModel("view").getProperty("/weeklySingleBusy")) {
                this.byId("weeklySingleDialog").close();
            }
        },

        onSubmitWeeklySingle: function () {
            var model = this.getModel("view");
            if (model.getProperty("/weeklySingleBusy")) { return; }

            var record = model.getProperty("/weeklySingle");
            var payload;
            try {
                payload = this._buildWeeklyLoad([record], record.Semana);
            } catch (error) {
                MessageBox.error(error.message);
                return;
            }
            return this._sendWeeklyLoad(payload, WEEKLY_LOAD_ENTITY_SET, "weeklySingleDialog", "/weeklySingleBusy");
        },

        onExcelSelected: function (event) {
            var file = event.getParameter("files") && event.getParameter("files")[0];
            if (!file) { return; }
            Diagnostics.upload("FILE-SELECTED", { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified });
            var model = this.getModel("view");
            model.setProperty("/uploadBusy", true);
            model.setProperty("/uploadFileName", "");
            model.setProperty("/uploadRows", []);
            model.setProperty("/uploadRowCount", 0);
            model.setProperty("/uploadJson", "");
            this._ensureXlsx().then(function () {
                var reader = new FileReader();
                reader.onload = function (loadEvent) {
                    try {
                        var operation = model.getProperty("/uploadOperation");
                        var rows = this._readWorkbook(
                            loadEvent.target.result,
                            file,
                            operation
                        );
                        var payload = this._buildPayload(rows, operation);
                        if (operation !== "WEEKLY") {
                            this._validateUploadPayload(payload);
                        }
                        model.setProperty("/uploadFileName", file.name);
                        model.setProperty("/uploadRows", rows);
                        model.setProperty("/uploadRowCount", rows.length);
                        model.setProperty("/uploadJson", this._formatUploadPreview(payload, operation));
                        MessageToast.show(rows.length + " empleado(s) listos para enviar");
                    } catch (error) {
                        Diagnostics.error("EMPLOYEE-UPLOAD", error, { file: file.name });
                        model.setProperty("/uploadRows", []);
                        model.setProperty("/uploadRowCount", 0);
                        model.setProperty("/uploadJson", "");
                        MessageBox.error("No fue posible leer el Excel. " + error.message);
                    } finally { model.setProperty("/uploadBusy", false); }
                }.bind(this);
                reader.onerror = function () {
                    model.setProperty("/uploadBusy", false);
                    MessageBox.error("El navegador no pudo leer el archivo seleccionado.");
                };
                reader.readAsArrayBuffer(file);
            }.bind(this)).catch(function (error) {
                Diagnostics.error("EMPLOYEE-UPLOAD", error, { file: file.name, phase: "LOAD-XLSX" });
                model.setProperty("/uploadBusy", false);
                MessageBox.error("No fue posible preparar la carga de Excel. " + error.message);
            });
        },

        onUploadOperationChange: function () {
            var model = this.getModel("view");
            var rows = model.getProperty("/uploadRows") || [];
            if (rows.length) {
                var operation = model.getProperty("/uploadOperation");
                var payload = this._buildPayload(rows, operation);
                model.setProperty("/uploadJson", this._formatUploadPreview(payload, operation));
                Diagnostics.upload("OPERATION-CHANGED", payload);
            }
        },

        _formatUploadPreview: function (payload) {
            return JSON.stringify(payload, null, 2);
        },

        _buildWeeklyLoad: function (rows, week) {
            if (!rows.length) { throw new Error("Agrega al menos un registro semanal."); }

            var requests = new Map();
            rows.forEach(function (row) {
                var number = cleanText(row.PersonalNumber);
                if (!number) {
                    throw new Error((row.__excelRow ? "Fila " + row.__excelRow + ": " : "") + "captura el número de personal.");
                }
                if (!requests.has(number)) {
                    requests.set(number, { PersonalNumber: number, Semana: week, ToWeekUpload: [] });
                }
                var item = { PersonalNumber: number, Semana: week };
                WEEKLY_DAY_FIELDS.forEach(function (field) { item[field] = cleanText(row[field]); });
                item.StatusRequest = "";
                item.Message = "";
                requests.get(number).ToWeekUpload.push(item);
            });
            return Array.from(requests.values());
        },

        _buildPayload: function (rows, operation) {
            if (operation === "WEEKLY") {
                return this._buildWeeklyLoad(rows, currentWeeklyLoadCode());
            }
            var requestId = this._requestId();
            var fields = this._fieldsForOperation(operation);
            var items = rows.map(function (row, index) {
                var item = { RequestId: requestId, ItemNo: pad(index + 1, 5) };
                fields.forEach(function (field) {
                    item[field] = cleanText(row[field]);
                });
                return item;
            });
            var payload = {
                RequestId: requestId,
                Operation: operation || "CREATE",
                ProcessingMode: "",
                ToEmployeesUpload: items
            };
            Diagnostics.upload("PAYLOAD-BUILT", payload);
            return payload;
        },

        _validateUploadPayload: function (payload) {
            var operation = cleanText(payload && payload.Operation) || "CREATE";
            var requiredFields = this._requiredFieldsForOperation(operation);

            ["RequestId", "Operation"].forEach(function (field) {
                if (!cleanText(payload && payload[field])) { throw new Error("Falta el campo de cabecera " + field + "."); }
            });
            if (!Object.prototype.hasOwnProperty.call(payload, "ProcessingMode")) {
                throw new Error("Falta el campo de cabecera ProcessingMode.");
            }
            if (payload.ProcessingMode !== "") {
                throw new Error("ProcessingMode debe enviarse vacío.");
            }
            if (!Array.isArray(payload.ToEmployeesUpload) || !payload.ToEmployeesUpload.length) {
                throw new Error("El Excel no contiene empleados para procesar.");
            }
            payload.ToEmployeesUpload.forEach(function (item, index) {
                var missing = requiredFields.find(function (field) {
                    return !cleanText(item[field]);
                });
                if (missing) {
                    throw new Error(
                        "Fila " + (index + 2) + ": falta " +
                        (FIELD_LABELS[missing] || missing) + "."
                    );
                }
                if (operation === "CREATE" && !/^\d{8}$/.test(item.HireDate)) {
                    throw new Error("Fila " + (index + 2) + ": HireDate debe usar AAAAMMDD.");
                }
                if (operation === "CREATE" && cleanText(item.BirthDate) && !/^\d{8}$/.test(item.BirthDate)) {
                    throw new Error("Fila " + (index + 2) + ": BirthDate debe usar AAAAMMDD o quedar vacío.");
                }
                if (operation === "CREATE" && !/^\S+@\S+\.\S+$/.test(item.Email)) {
                    throw new Error("Fila " + (index + 2) + ": el correo no es válido.");
                }
                if (item.RequestId !== payload.RequestId) { throw new Error("Fila " + (index + 2) + ": RequestId no coincide."); }
            });
            Diagnostics.upload("VALIDATED", { count: payload.ToEmployeesUpload.length, operation: payload.Operation });
            return payload;
        },

        onSubmitEmployeeUpload: function () {
            var model = this.getModel("view");
            if (model.getProperty("/uploadBusy")) { return; }
            var payload;
            try {
                var preview = model.getProperty("/uploadJson");
                if (model.getProperty("/uploadOperation") === "WEEKLY") {
                    var requests = JSON.parse(preview || "[]");
                    if (!requests.length) { return; }
                    var entitySet = cleanText(model.getProperty("/uploadEntitySet")) || WEEKLY_LOAD_ENTITY_SET;
                    return this._sendWeeklyLoad(requests, entitySet, "employeeUploadDialog", "/uploadBusy");
                }
                payload = this._validateUploadPayload(JSON.parse(preview || "{}"));
            }
            catch (error) { MessageBox.error("No se puede enviar la carga. " + error.message); return; }
            this._sendPayload(payload, false);
        },

        _sendWeeklyLoad: async function (requests, entitySet, dialogId, busyPath) {
            var model = this.getModel("view");
            var sentHeaders = 0;
            var sentItems = 0;
            model.setProperty(busyPath, true);
            try {
                for (var request of requests) {
                    await this._attendanceApi.uploadEmployees(request, entitySet);
                    sentHeaders += 1;
                    sentItems += request.ToWeekUpload.length;
                }
                this.byId(dialogId).close();
                MessageBox.success(sentHeaders + " cabecera(s) y " + sentItems + " posición(es) enviadas a SAP.");
            } catch (error) {
                if (dialogId === "employeeUploadDialog" && sentHeaders) {
                    var pending = requests.slice(sentHeaders);
                    var pendingNumbers = new Set(pending.map(function (request) { return request.PersonalNumber; }));
                    var pendingRows = model.getProperty("/uploadRows").filter(function (row) {
                        return pendingNumbers.has(cleanText(row.PersonalNumber));
                    });
                    model.setProperty("/uploadJson", this._formatUploadPreview(pending));
                    model.setProperty("/uploadRows", pendingRows);
                    model.setProperty("/uploadRowCount", pendingRows.length);
                }
                MessageBox.error("Se enviaron " + sentHeaders + " de " + requests.length + " cabeceras semanales.", {
                    details: error.message
                });
            } finally {
                model.setProperty(busyPath, false);
            }
        },

        _sendPayload: function (payload, editing) {
            var model = this.getModel("view");
            var entitySet = cleanText(model.getProperty("/uploadEntitySet")) || "EmployeeUploadRequestSet";
            var activeBusyPath = editing ? "/editBusy" : "/uploadBusy";
            var activeDialogId = editing ? "employeeEditDialog" : "employeeUploadDialog";
            model.setProperty(activeBusyPath, true);
            Diagnostics.upload("POST", { entitySet: entitySet, payload: payload });

            return this._attendanceApi.uploadEmployees(payload, entitySet).then(function (response) {
                Diagnostics.upload("RESPONSE", response);
                this.byId(activeDialogId).close();
                MessageBox.success(payload.ToEmployeesUpload.length + " registro(s) enviados a SAP.", {
                    details: JSON.stringify(response, null, 2)
                });
            }.bind(this)).catch(function (error) {
                Diagnostics.error("EMPLOYEE-UPLOAD", error, { entitySet: entitySet, payload: payload, responseBody: error.responseBody });
                MessageBox.error("SAP rechazó la carga de usuarios.", {
                    details: [
                        error.personalNumber ? "Nómina: " + error.personalNumber : "",
                        error.message,
                        error.responseBody
                    ].filter(Boolean).join("\n\n")
                });
            }).finally(function () { model.setProperty(activeBusyPath, false); });
        },

        onCloseUploadDialog: function () {
            if (!this.getModel("view").getProperty("/uploadBusy")) { this.byId("employeeUploadDialog").close(); }
        },

        onOpenEmployeeEdit: function (event) {
            var context = event.getSource().getBindingContext("view");
            var source = context && context.getObject();
            if (!source) { return; }
            var item = this._emptyEmployee();
            ITEM_FIELDS.forEach(function (field) { item[field] = cleanText(source[field]); });
            item.PersonnelNumber = item.PersonnelNumber || cleanText(source.number);
            item.FirstName = item.FirstName || cleanText(source.firstName) || cleanText(source.name);
            item.LastName = item.LastName || cleanText(source.lastName);
            item.Position = item.Position || cleanText(source.position) || cleanText(source.role);
            item.PersonnelArea = item.PersonnelArea || cleanText(source.personnelArea) || cleanText(source.centerCode);
            item.PersonnelSubarea = item.PersonnelSubarea || cleanText(source.personnelSubarea) || cleanText(source.base);
            item.Zone = item.Zone || cleanText(source.zoneCode) || cleanText(source.zone);
            item.Schedule = item.Schedule || cleanText(source.scheduleCode);
            item.Email = item.Email || cleanText(source.email);
            this.getModel("view").setProperty("/editEmployee", item);
            this.getModel("view").setProperty("/uploadEntitySet", "EmployeeUploadRequestSet");
            Diagnostics.upload("EDIT-OPENED", item);
            this.byId("employeeEditDialog").open();
        },

        onSubmitEmployeeEdit: function () {
            var item = Object.assign({}, this.getModel("view").getProperty("/editEmployee"));
            var payload = this._buildPayload([item], "UPDATE");
            try { this._validateUploadPayload(payload); }
            catch (error) { MessageBox.error("No se puede actualizar el empleado. " + error.message); return; }
            this._sendPayload(payload, true);
        },

        onCloseEmployeeEdit: function () {
            if (!this.getModel("view").getProperty("/editBusy")) { this.byId("employeeEditDialog").close(); }
        },

        onDownloadTemplate: function () {
            this._downloadOperationWorkbook("CREATE", false);
        },

        onDownloadExample: function () {
            this._downloadOperationWorkbook("CREATE", true);
        },

        onDownloadUploadTemplate: function () {
            this._downloadOperationWorkbook(
                this.getModel("view").getProperty("/uploadOperation"),
                false
            );
        },

        onDownloadUploadExample: function () {
            this._downloadOperationWorkbook(
                this.getModel("view").getProperty("/uploadOperation"),
                true
            );
        },

        _exampleRowForOperation: function (operation) {
            if (operation === "WEEKLY") {
                return ["99000007", currentWeeklyLoadCode(), "Home Office", "Vacaciones", "", "Viaje de negocios", "", "", ""];
            }
            var example = {
                PersonnelNumber: "01111199",
                HireDate: "20261115",
                Position: "ANALISTA",
                PersonnelArea: "ML01",
                EmployeeGroup: "X",
                EmployeeSubgroup: "CONFIANZA",
                FirstName: "USUARIO",
                LastName: "EJEMPLO",
                SecondLastName: "PRUEBA",
                BirthDate: "19900101",
                Language: "ES",
                BirthCountry: "MX",
                Gender: "M",
                PersonnelSubarea: "Base Centro",
                AttendanceChannel: "AMBOS",
                Zone: "ZONA CENTRO",
                City: "CIUDAD DE MÉXICO",
                Region: "CDMX",
                Municipality: "MIGUEL HIDALGO",
                Country: "MX",
                ResidenceType: "PROPIA",
                Schedule: "Z01",
                Email: "USUARIO.EJEMPLO@MELCO.COM.MX"
            };

            return this._fieldsForOperation(operation).map(function (field) {
                return example[field] || "";
            });
        },

        _uploadColumnLabel: function (field) {
            var weeklyLabels = { PersonalNumber: "PersonalNumber", Miercoles: "Miércoles", Sabado: "Sábado" };
            return weeklyLabels[field] || FIELD_LABELS[field] || field;
        },

        _downloadOperationWorkbook: function (operation, includeExample) {
            var normalizedOperation = UPLOAD_CONFIGURATION[operation]
                ? operation
                : "CREATE";
            var fields = this._fieldsForOperation(normalizedOperation);
            var matrix = [fields.map(function (field) {
                return this._uploadColumnLabel(field);
            }, this)];
            var fileNames = {
                CREATE: "Plantilla_Creacion_Usuarios.xlsx",
                UPDATE: "Plantilla_Modificacion_Usuarios.xlsx",
                WEEKLY: "Plantilla_Carga_Semanal.xlsx"
            };

            if (includeExample) {
                matrix.push(this._exampleRowForOperation(normalizedOperation));
            }

            this._ensureXlsx().then(function () {
                var worksheet = XLSX.utils.aoa_to_sheet(matrix);
                var workbook = XLSX.utils.book_new();

                XLSX.utils.book_append_sheet(
                    workbook,
                    worksheet,
                    "Layout_Carga"
                );
                XLSX.writeFile(
                    workbook,
                    includeExample
                        ? fileNames[normalizedOperation].replace(
                            "Plantilla_",
                            "Ejemplo_"
                        )
                        : fileNames[normalizedOperation]
                );
            }).catch(function (error) {
                Diagnostics.error("EMPLOYEE-UPLOAD", error, {
                    phase: "DOWNLOAD-TEMPLATE",
                    operation: normalizedOperation
                });
                MessageBox.error(
                    "No fue posible preparar la plantilla. " +
                    error.message
                );
            });
        },

        _scrollUsersTable: function (iDelta) {
            var oContainer = this.byId("usersTableScroll");
            var oDomRef = oContainer && oContainer.getDomRef();
            var oScroller = oDomRef && (oDomRef.querySelector(".sapMScrollContScroll") || oDomRef);
            if (!oScroller) {
                MessageToast.show("La tabla todavía no está lista para desplazarse.");
                return;
            }
            if (typeof oScroller.scrollBy === "function") {
                oScroller.scrollBy({ left: iDelta, top: 0, behavior: "smooth" });
            } else {
                oScroller.scrollLeft += iDelta;
            }
        },

        onScrollUsersLeft: function () {
            this._scrollUsersTable(-720);
        },

        onScrollUsersRight: function () {
            this._scrollUsersTable(720);
        },

        onExport: function () {
            this._ensureXlsx().then(function () {
                var rows = (this.getModel("view").getProperty("/employees") || []).map(function (employee) {
                    var result = {};
                    ITEM_FIELDS.forEach(function (field) { result[field] = cleanText(employee[field]); });
                    return result;
                });
                Diagnostics.upload("EXPORT", { count: rows.length, rows: rows });
                var worksheet = XLSX.utils.json_to_sheet(rows);
                var workbook = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(workbook, worksheet, "Usuarios");
                XLSX.writeFile(workbook, "usuarios-monitor.xlsx");
            }.bind(this)).catch(function (error) {
                Diagnostics.error("EMPLOYEE-UPLOAD", error, { phase: "EXPORT" });
                MessageBox.error("No fue posible preparar la exportación. " + error.message);
            });
        },

        onOpenUserMap: function (event) {
            var employee = event.getSource().getBindingContext("view").getObject();
            this.navTo("mapUser", { zoneId: employee.zoneId, employeeId: employee.id });
        },

        onOpenUserPerformance: function (event) {
            var listItem = event.getParameter && event.getParameter("listItem");
            var context = (listItem || event.getSource()).getBindingContext("view");
            var employee = context && context.getObject();
            if (employee && employee.id) { this.navTo("userPerformance", { employeeId: employee.id }); }
        },

        onNavOverview: function () { this.navTo("overview"); }
    });
});
