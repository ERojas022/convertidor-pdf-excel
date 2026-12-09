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

    // Filtrar líneas que parezcan registros (ej. inician con 6 dígitos de N° Alta y fecha dd/mm/aa)
    const regexRegistro = /^(\d{6})\s+(\d{2}\/\d{2}\/\d{2})\s+(\S+)\s+(\S+)\s+(.*)$/;

    for (const linea of lineasTexto) {
      const lineaLimpia = linea.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
      const match = lineaLimpia.match(regexRegistro);

      if (match) {
        const [, nAlta, fecha, tipoDoc, nDoc, resto] = match;
        const parsed = parsearRestoFila(resto);

        registrosExtraidos.push({
          "N° ALTA": nAlta,
          "Fecha": fecha,
          "Tipo Doc.": tipoDoc,
          "N° Doc.": nDoc,
          "Año SIAF": parsed.anioSiaf,
          "N° SIAF": parsed.nSiaf,
          "NSG": parsed.nsg,
          "DESCRIPCIÓN": parsed.descripcion,
          "Serie": parsed.serie,
          "Marca": parsed.marca,
          "Modelo": parsed.modelo,
          "Motor": parsed.motor,
          "CAUSAL": parsed.causal,
          "PRECIO": parsed.precio,
          "Gran Unidad": parsed.granUnidad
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

function parsearRestoFila(texto) {
  let restante = texto.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();

  // 1. Extraer Año SIAF (4 dígitos) y N° SIAF (ej. 10 dígitos) si existen antes del NSG
  let anioSiaf = "";
  let nSiaf = "";
  const matchSiaf = restante.match(/^(\d{4})\s+(\d{6,12})\s+(.*)$/);
  if (matchSiaf) {
    anioSiaf = matchSiaf[1];
    nSiaf = matchSiaf[2];
    restante = matchSiaf[3].trim();
  }

  // 2. Extraer NSG (código con guiones al inicio, ej. 7010-10-010-0322-00016 o 3770-10-205-0030-00041)
  let nsg = "";
  const matchNsg = restante.match(/^(\d+(?:-\d+)+)\s+(.*)$/);
  if (matchNsg) {
    nsg = matchNsg[1];
    restante = matchNsg[2].trim();
  }

  // 3. Extraer PRECIO y GRAN UNIDAD al final (ej. 3,686.04 0790 - COSALE)
  let precio = "";
  let granUnidad = "";
  const matchPrecio = restante.match(/(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\s*(.*)$/);
  if (matchPrecio) {
    precio = matchPrecio[1];
    granUnidad = matchPrecio[2].trim();
    restante = restante.slice(0, matchPrecio.index).trim();
  }

  // 4. Extraer CAUSAL conocida si aparece antes del precio
  let causal = "";
  const patronesCausal = [
    /aceptaci[oó]n\s+de\s+donaci[oó]n/i,
    /adquisici[oó]n/i,
    /reposici[oó]n/i,
    /transferencia/i,
    /donaci[oó]n/i,
    /\balta\b/i
  ];

  for (const regexCausal of patronesCausal) {
    const matchC = restante.match(regexCausal);
    if (matchC) {
      causal = matchC[0].trim();
      restante = restante.slice(0, matchC.index).trim();
      break;
    }
  }

  return {
    anioSiaf,
    nSiaf,
    nsg,
    descripcion: restante,
    serie: "",
    marca: "",
    modelo: "",
    motor: "",
    causal,
    precio,
    granUnidad
  };
}

function renderizarTabla(datos) {
  tbody.innerHTML = "";
  for (const fila of datos) {
    const tr = document.createElement("tr");
    Object.values(fila).forEach((valor) => {
      const td = document.createElement("td");
      td.textContent = valor;
      tr.appendChild(td);
    });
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
