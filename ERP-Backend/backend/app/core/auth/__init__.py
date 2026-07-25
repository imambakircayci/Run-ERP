"""Yeniden kullanılabilir kimlik doğrulama çekirdeği (admin + ileride tenant ortak).

Bu paketteki modüller 'admin' kavramını bilmez; bir Principal (kim) üzerinden çalışır.
Böylece aynı çekirdek ileride ERP tenant kullanıcılarına da uygulanabilir.
Bkz. docs/guvenlik/admin-auth-tasarim.md
"""
