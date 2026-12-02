package main

import "net/http"

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/lookup", lookup)
	mux.HandleFunc("/download", download)
	mux.HandleFunc("/welcome", welcome)
	mux.HandleFunc("/welcome/safe", safeWelcome)
	mux.HandleFunc("/manual", manual)
	mux.HandleFunc("/health", health)
	http.ListenAndServe("127.0.0.1:4103", mux)
}
