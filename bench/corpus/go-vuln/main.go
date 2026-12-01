package main

import (
	"crypto/tls"
	"database/sql"
	"net/http"
	"os/exec"
)

func handler(db *sql.DB, w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	rows, _ := db.Query("SELECT name FROM users WHERE id = " + id)
	defer rows.Close()
	out, _ := exec.Command("sh", "-c", "ls "+r.URL.Query().Get("dir")).Output()
	w.Write(out)
}

func client() *http.Client {
	return &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}}
}
