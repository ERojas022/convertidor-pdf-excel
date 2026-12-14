pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const pdfInput = document.getElementById("pdfInput");
const btnExport = document.getElementById("btnExport");
const statusEl = document.getElementById("status");
const tbody = document.querySelector("#resultTable tbody");

let registrosExtraidos = [];

pdfInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  statusEl.textContent = "Leyendo PDF...";
  tbody.innerHTML = "";
  registrosExtraidos = [];
  btnExport.disabled = true;

  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const lineasTexto = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Agrupar elementos por coordenada Y aproximada
      const filasMap = new Map();
      for (const item of textContent.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform[5]);
        const x = item.transform[4];

        let claveY = null;
        for (const existenteY of filasMap.keys()) {
          if (Math.abs(existenteY - y) <= 3) {
            claveY = existenteY;
            break;
          }
        }
        if (claveY === null) {
          claveY = y;
          filasMap.set(claveY, []);
        }
        filasMap.get(claveY).push({ x, str: item.str.trim() });
      }

      // Ordenar de arriba hacia abajo y de izquierda a derecha
      const ysOrdenados = Array.from(filasMap.keys()).sort((a, b) => b - a);
      for (const y of ysOrdenados) {
        const filaOrdenada = filasMap.get(y).sort((a, b) => a.x - b.x);
        const textoLinea = filaOrdenada.map((el) => el.str).join(" ");
        lineasTexto.push(textoLinea);
      }
    }

    // Extraer N° ALTA (6 dígitos), FECHA (dd/mm/aa o dd/mm/aaaa), TIPO DOC (ej. NEA, O/C, OF) y N° DOC
    const regexRegistro = /^(\d{6})\s+(\d{2}\/\d{2}\/\d{2,4})\s+(\S+)\s+(\S+)/;

    for (const linea of lineasTexto) {
      const lineaLimpia = linea.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
      const match = lineaLimpia.match(regexRegistro);

      if (match) {
        registrosExtraidos.push({
          "N° ALTA": match[1],
          "FECHA": match[2],
          "TIPO DOC": match[3],
          "N° DOC": match[4]
        });
      }
    }

    renderizarTabla(registrosExtraidos);
    statusEl.textContent = `Se encontraron ${registrosExtraidos.length} registros.`;
    if (registrosExtraidos.length > 0) {
      btnExport.disabled = false;
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Error al procesar el PDF. Verifica si es un PDF con texto seleccionable.";
  }
});

function renderizarTabla(datos) {
  tbody.innerHTML = "";
  for (const fila of datos) {
    const tr = document.createElement("tr");

    const tdAlta = document.createElement("td");
    tdAlta.textContent = fila["N° ALTA"];
    tr.appendChild(tdAlta);

    const tdFecha = document.createElement("td");
    tdFecha.textContent = fila["FECHA"];
    tr.appendChild(tdFecha);

    const tdTipoDoc = document.createElement("td");
    tdTipoDoc.textContent = fila["TIPO DOC"];
    tr.appendChild(tdTipoDoc);

    const tdNDoc = document.createElement("td");
    tdNDoc.textContent = fila["N° DOC"];
    tr.appendChild(tdNDoc);

    tbody.appendChild(tr);
  }
}

btnExport.addEventListener("click", () => {
  if (!registrosExtraidos.length) return;
  const worksheet = XLSX.utils.json_to_sheet(registrosExtraidos);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Patrimonio");
  XLSX.writeFile(workbook, "control_patrimonial.xlsx");
});
