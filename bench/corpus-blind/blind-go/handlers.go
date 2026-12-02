package main

import (
	"fmt"
	"html/template"
	"net/http"
)

func lookup(w http.ResponseWriter, r *http.Request) {
	output, err := resolveHost(r.URL.Query().Get("host"))
	if err != nil { http.Error(w, "Lookup failed", 500); return }
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write(output)
}

func download(w http.ResponseWriter, r *http.Request) {
	body, err := readAttachment(r.URL.Query().Get("name"))
	if err != nil { http.Error(w, "Missing attachment", 404); return }
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Write(body)
}

func welcome(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprintf(w, "<h1>Welcome %s</h1>", r.URL.Query().Get("name"))
}

func safeWelcome(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	template.Must(template.New("welcome").Parse("<h1>Welcome {{.}}</h1>")).Execute(w, r.URL.Query().Get("name"))
}

func manual(w http.ResponseWriter, r *http.Request) {
	text, err := readManual(r.URL.Query().Get("page"))
	if err != nil { http.NotFound(w, r); return }
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write(text)
}

func health(w http.ResponseWriter, r *http.Request) {
	output, _ := buildVersion()
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write(output)
}
