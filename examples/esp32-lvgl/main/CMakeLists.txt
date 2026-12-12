# The face component and LVGL come from main/idf_component.yml, which also adds them to this
# component's requirements.
idf_component_register(SRCS "main.c" PRIV_REQUIRES esp_timer)
