/* PJF Editor - site (roda no celular). Conversa só com o "carteiro" (Apps Script). */
(function () {
  "use strict";
  var app = document.getElementById("app");
  var MAX_CHARS = 32;             // igual a legenda_max_caracteres do config.json
  var timer = null;
  var NOMES_STATUS = {
    na_fila: "Na fila", transcrevendo: "Transcrevendo", revisar: "Revisar",
    aprovado: "Na fila do vídeo", renderizando: "Gerando vídeo", pronto: "Pronto",
    erro: "Erro", expirado: "Expirado", cancelado: "Cancelado"
  };
  var FINAIS = ["pronto", "expirado", "cancelado"];
  var timerPrevia = null;

  /* ---------- conversa com o carteiro ---------- */
  function get(params) {
    var q = new URLSearchParams(params).toString();
    return fetch(PJF.CARTEIRO + "?" + q).then(lerResposta);
  }
  function post(dados) {
    dados.codigo = localStorage.getItem("pjf_codigo") || "";
    // text/plain evita a "pré-consulta" de CORS, que o Apps Script não aceita
    return fetch(PJF.CARTEIRO, { method: "POST", body: JSON.stringify(dados),
      headers: { "Content-Type": "text/plain;charset=utf-8" } }).then(lerResposta);
  }
  function lerResposta(r) {
    return r.json().then(function (j) {
      if (j.erro) throw new Error(j.erro);
      return j;
    });
  }

  /* ---------- utilidades ---------- */
  function usar(id) {
    app.innerHTML = "";
    app.appendChild(document.getElementById(id).content.cloneNode(true));
  }
  function $(sel) { return app.querySelector(sel); }
  function tempo(s) {
    s = Math.floor(s);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function parar() {
    if (timer) clearTimeout(timer);
    if (timerPrevia) clearTimeout(timerPrevia);
    timer = timerPrevia = null;
    var v = document.getElementById("r-video");  // solta o vídeo da memória ao sair da tela
    if (v && v.src) { v.pause(); URL.revokeObjectURL(v.src); }
  }

  /* ---------- telas ---------- */
  function rota() {
    parar();
    var m = location.hash.match(/^#\/p\/([\w-]+)/);
    if (!localStorage.getItem("pjf_codigo")) return telaCodigo();
    if (m) return telaPedido(m[1]);
    telaInicio();
  }

  function telaCodigo() {
    usar("t-codigo");
    $("#f-codigo").onsubmit = function (e) {
      e.preventDefault();
      var b = e.target.querySelector("button"), erro = $("#erro-codigo");
      erro.hidden = true;
      b.disabled = true; b.textContent = "Conferindo…";
      localStorage.setItem("pjf_codigo", e.target.codigo.value.trim());
      post({ acao: "entrar" }).then(rota).catch(function (err) {
        localStorage.removeItem("pjf_codigo");
        erro.textContent = /código da equipe/i.test(err.message)
          ? "Código errado. Confira e tente de novo." : "Sem conexão (" + err.message + ").";
        erro.hidden = false;
        b.disabled = false; b.textContent = "Entrar";
      });
    };
  }

  function telaInicio() {
    usar("t-inicio");
    app.querySelectorAll("[data-conta]").forEach(function (el) { el.textContent = PJF.CONTA; });
    $("#link").addEventListener("input", function () {
      $("#b-pasta").hidden = this.value.indexOf("/folders/") < 0;
    });
    $("#f-envio").onsubmit = function (e) {
      e.preventDefault();
      var f = e.target, b = $("#b-enviar"), erro = $("#erro-envio");
      erro.hidden = true;
      b.disabled = true; b.textContent = "Conferindo o link…";
      post({ acao: "criar", link: f.link.value.trim(), formato: f.formato.value, juntar: f.juntar.value,
        cortar_pausas: f.cortar.checked,
        credito: { nome: f.cred_nome.value.trim(), cargo: f.cred_cargo.value.trim() } })
        .then(function (r) {
          if (r.ids.length === 1) { location.hash = "#/p/" + r.id; return; }
          telaInicio();  // vários pedidos: mostra todos na lista
          var ok = $("#ok-envio");
          ok.textContent = "✓ " + r.ids.length + " vídeos enviados. Cada um aparece na lista abaixo.";
          ok.hidden = false;
        })
        .catch(function (err) {
          if (/código da equipe/i.test(err.message)) localStorage.removeItem("pjf_codigo");
          erro.textContent = err.message; erro.hidden = false;
          b.disabled = false; b.textContent = "Enviar";
        });
    };
    get({ acao: "lista" }).then(function (lista) {
      var ul = $("#lista");
      if (!ul) return;
      ul.innerHTML = lista.length ? "" : '<li class="vazio">Nenhum pedido ainda.</li>';
      lista.forEach(function (p) {
        var li = document.createElement("li");
        li.innerHTML = '<a><span class="nome"></span><span class="selo"></span></a>';
        li.querySelector("a").href = "#/p/" + p.id;
        li.querySelector(".nome").textContent = p.nome_arquivo || p.id;
        var selo = li.querySelector(".selo");
        selo.textContent = NOMES_STATUS[p.status] || p.status;
        selo.classList.add(p.status);
        ul.appendChild(li);
      });
    }).catch(function () {
      var ul = $("#lista");
      if (ul) ul.innerHTML = '<li class="vazio">Não consegui carregar a lista.</li>';
    });
  }

  function telaPedido(id) {
    usar("t-pedido");
    var revisaoMontada = false;

    function atualizar() {
      get({ acao: "status", id: id }).then(function (p) {
        if (location.hash.indexOf(id) < 0) return;
        $("#p-nome").textContent = p.nome_arquivo || "Pedido";
        marcarEtapas(p.status);
        var andamento = ["na_fila", "transcrevendo", "aprovado", "renderizando"].indexOf(p.status) >= 0;
        $("#p-andamento").hidden = !andamento;
        $("#p-barra").style.width = (p.status === "na_fila" || p.status === "aprovado" ? 3 : p.progresso) + "%";
        $("#p-msg").textContent = p.mensagem || "";
        $("#p-pronto").hidden = p.status !== "pronto";
        if (p.status === "pronto") {
          $("#p-baixar").href = p.link_baixar;
          $("#p-ver").href = p.link_ver;
        }
        var erro = $("#p-erro");
        erro.hidden = ["erro", "expirado", "cancelado"].indexOf(p.status) < 0;
        erro.textContent = p.mensagem || "";
        $("#b-cancelar").hidden = FINAIS.indexOf(p.status) >= 0;
        if (p.status === "revisar" && !revisaoMontada) {
          revisaoMontada = true;
          montarRevisao(p);
        }
        if (p.status !== "revisar") $("#revisao").hidden = true;
        if (andamento) timer = setTimeout(atualizar, 4000);
      }).catch(function (err) {
        $("#p-msg").textContent = "Sem conexão (" + err.message + "). Tentando de novo…";
        timer = setTimeout(atualizar, 8000);
      });
    }
    atualizar();

    $("#b-cancelar").onclick = function () {
      var b = this;
      if (!confirm("Cancelar este vídeo? O PC para de trabalhar nele e não dá para desfazer.")) return;
      b.disabled = true; b.textContent = "Cancelando…";
      post({ acao: "cancelar", id: id }).then(function () {
        localStorage.removeItem("pjf_rascunho_" + id);
        parar();
        $("#revisao").hidden = true;
        atualizar();
      }).catch(function (err) {
        alert("Não deu certo: " + err.message);
      }).then(function () { b.disabled = false; b.textContent = "Cancelar vídeo"; });
    };

    function marcarEtapas(status) {
      var ordem = ["na_fila", "transcrevendo", "revisar", "renderizando", "pronto"];
      var atual = { aprovado: "renderizando" }[status] || status;
      var i = ordem.indexOf(atual);
      app.querySelectorAll("#etapas li").forEach(function (li, j) {
        li.className = j < i || atual === "pronto" ? "feita" : j === i ? "atual" : "";
      });
    }

    function montarRevisao(p) {
      var chave = "pjf_rascunho_" + id;
      var rascunho = JSON.parse(localStorage.getItem(chave) || "{}");
      var ol = $("#frases");
      $("#revisao").hidden = false;
      $("#r-drive").href = p.link || "https://drive.google.com/file/d/" + p.arquivo_id + "/view";
      var cred = p.credito || {};
      $("#r-cred-nome").value = rascunho.cred_nome !== undefined ? rascunho.cred_nome : cred.nome || "";
      $("#r-cred-cargo").value = rascunho.cred_cargo !== undefined ? rascunho.cred_cargo : cred.cargo || "";
      $("#r-credito").open = !!(cred.nome || cred.cargo);
      ["nome", "cargo"].forEach(function (k) {
        $("#r-cred-" + k).addEventListener("input", function () {
          rascunho["cred_" + k] = this.value;
          localStorage.setItem(chave, JSON.stringify(rascunho));
        });
      });
      var player = montarPlayer(p);

      p.legendas.forEach(function (l, i) {
        var li = document.createElement("li");
        li.innerHTML = '<button type="button" class="tempo"></button><div class="texto" contenteditable="true" ' +
          'spellcheck="true" lang="pt-BR" enterkeyhint="done"></div>';
        var bt = li.querySelector(".tempo");
        bt.textContent = "▶ " + tempo(l.ini);
        bt.onclick = function () { player.tocarDe(i); };
        var t = li.querySelector(".texto");
        t.addEventListener("focus", function () { player.irPara(i); });
        t.textContent = rascunho[i] !== undefined ? rascunho[i] : l.texto;
        function marcar() {
          var v = t.textContent.trim();
          li.classList.toggle("editada", v !== l.texto && v !== "");
          li.classList.toggle("apagada", v === "");
          li.classList.toggle("longa", v.length > MAX_CHARS + 6);
        }
        t.addEventListener("input", function () {
          rascunho[i] = t.textContent.trim();
          localStorage.setItem(chave, JSON.stringify(rascunho));
          marcar(); contar();
        });
        t.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); t.blur(); }
        });
        t.addEventListener("paste", function (e) {  // cola só texto puro
          e.preventDefault();
          document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text"));
        });
        marcar();
        ol.appendChild(li);
      });

      function contar() {
        var n = app.querySelectorAll(".frases li.editada, .frases li.apagada").length;
        $("#r-contagem").textContent = p.legendas.length + " frases" +
          (n ? " · " + n + (n === 1 ? " corrigida" : " corrigidas") : "");
      }
      contar();

      $("#b-aprovar").onclick = function () {
        var b = this;
        if (!confirm("Aprovar a legenda e gerar o vídeo?")) return;
        var legendas = p.legendas.map(function (l, i) {
          var li = ol.children[i];
          return { ini: l.ini, fim: l.fim, texto: li.querySelector(".texto").textContent.replace(/\s+/g, " ").trim() };
        });
        b.disabled = true; b.textContent = "Enviando…";
        var credito = { nome: $("#r-cred-nome").value.trim(), cargo: $("#r-cred-cargo").value.trim() };
        post({ acao: "aprovar", id: id, legendas: legendas, credito: credito }).then(function () {
          localStorage.removeItem(chave);
          $("#revisao").hidden = true;
          atualizar();
        }).catch(function (err) {
          alert("Não deu certo: " + err.message);
          b.disabled = false; b.textContent = "Aprovar e gerar vídeo";
        });
      };
    }
  }

  /* ---------- player da revisão ----------
     O PC manda uma versão leve do vídeo uns 20 s depois da legenda; o carteiro a entrega
     aqui (o Drive não deixa sites tocarem vídeos dele direto). */
  function montarPlayer(p) {
    var id = p.id, v = $("#r-video"), aviso = $("#r-aviso"), leg = $("#r-leg"),
      play = $("#r-play"), relogio = $("#r-tempo"), ol = $("#frases");
    var pronto = false, atual = -1, esperas = 0;

    function falhou(msg) {
      aviso.textContent = msg;
      $("#r-drive").hidden = false;
    }
    function carregar(temPrevia) {
      if (location.hash.indexOf(id) < 0) return;
      if (!temPrevia) {
        if (++esperas > 40) return falhou("O vídeo de revisão não chegou. Use o link abaixo.");
        timerPrevia = setTimeout(function () {
          get({ acao: "status", id: id }).then(function (s) {
            if (s.status === "revisar") carregar(s.tem_previa);
          }).catch(function () { carregar(false); });
        }, 6000);
        return;
      }
      aviso.textContent = "Baixando o vídeo…";
      post({ acao: "previa", id: id }).then(function (r) {
        if (!r.previa) return carregar(false);
        return fetch("data:video/mp4;base64," + r.previa).then(function (x) { return x.blob(); })
          .then(function (blob) {
            if (location.hash.indexOf(id) < 0) return;
            v.src = URL.createObjectURL(blob);
          });
      }).catch(function () { falhou("Não consegui baixar o vídeo. Use o link abaixo."); });
    }
    carregar(p.tem_previa);

    v.addEventListener("loadedmetadata", function () {
      pronto = true;
      aviso.hidden = true;
      play.hidden = false;
      sincronizar();
    });
    v.addEventListener("error", function () { if (v.src) falhou("Não consegui tocar o vídeo."); });
    v.addEventListener("play", function () { play.hidden = true; });
    v.addEventListener("pause", function () { play.hidden = false; });
    v.addEventListener("timeupdate", sincronizar);
    v.addEventListener("seeked", sincronizar);
    $("#player").addEventListener("click", function () {
      if (!pronto) return;
      if (v.paused) v.play(); else v.pause();
    });

    function sincronizar() {
      var t = v.currentTime, ls = p.legendas, i = -1;
      for (var k = 0; k < ls.length && ls[k].ini <= t + 0.05; k++) i = k;
      var dentro = i >= 0 && t < ls[i].fim;
      var texto = dentro ? ol.children[i].querySelector(".texto").textContent.trim() : "";
      leg.hidden = !texto;
      if (texto) {
        leg.innerHTML = "<span></span>";
        leg.firstChild.textContent = texto;
      }
      relogio.textContent = tempo(t) + " / " + tempo(v.duration || 0);
      // caixa de crédito: 5 s a partir da primeira fala, como no vídeo final
      var ini0 = ls.length ? ls[0].ini : 0, cn = $("#r-cred-nome").value.trim(),
        cc = $("#r-cred-cargo").value.trim(), cr = $("#r-cred");
      cr.hidden = !(cn || cc) || t < ini0 || t >= ini0 + 5;
      cr.querySelector(".n").textContent = cn;
      cr.querySelector(".c").textContent = cc;
      if (i !== atual) {
        if (atual >= 0 && ol.children[atual]) ol.children[atual].classList.remove("tocando");
        atual = i;
        if (i >= 0) {
          ol.children[i].classList.add("tocando");
          var editando = ol.contains(document.activeElement);
          if (!v.paused && !editando) ol.children[i].scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
    }

    return {
      tocarDe: function (i) {   // botão do horário: toca a partir da frase
        if (!pronto) return;
        v.currentTime = Math.max(0, p.legendas[i].ini - 0.1);
        v.play();
      },
      irPara: function (i) {    // começou a corrigir uma frase: deixa o vídeo parado nela
        if (!pronto || !v.paused) return;
        v.currentTime = p.legendas[i].ini;
      }
    };
  }

  window.addEventListener("hashchange", rota);
  rota();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
