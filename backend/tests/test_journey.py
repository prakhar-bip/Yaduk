def test_journey_requires_auth(client):
    """Unauthenticated journey access returns 401."""
    res = client.get("/api/journey")
    assert res.status_code == 401

    res_put = client.put("/api/journey", json={"state": {"stage": "discovery"}})
    assert res_put.status_code == 401


def test_journey_crud_and_student_sync(client, auth_headers):
    """Authenticated user can save, reload, update, and delete journey in DB."""
    # Initially empty
    res_get = client.get("/api/journey", headers=auth_headers)
    assert res_get.status_code == 200
    assert res_get.json()["exists"] is False

    # Save initial journey + profile
    payload = {
        "stage": "blueprint",
        "xp": 650,
        "badges": ["explorer", "strategist", "architect"],
        "selectedIdeaId": "idea-1",
        "ideas": [{"id": "idea-1", "name": "Smart Campus Tutor"}],
        "blueprint": {"title": "Smart Campus Tutor AI"},
        "profile": {
            "name": "Test Student",
            "fieldOfStudy": "Computer Science",
            "yearOfStudy": "4th Year",
            "skills": ["Python", "FastAPI"],
            "languages": ["Python", "TypeScript"],
            "frameworks": ["React", "FastAPI"],
            "aiKnowledge": "Intermediate",
            "previousProjects": "Built a web scraper",
            "experienceLevel": "Intermediate",
            "interests": ["AI"],
            "domains": ["EdTech"],
            "careerGoal": "AI Engineer",
            "projectType": "Product",
            "hoursPerWeek": 15,
            "weeks": 12,
            "teamSize": "Solo",
            "resources": ["Laptop only"],
            "complexity": "Production",
        },
    }
    res_save = client.put("/api/journey", json={"state": payload}, headers=auth_headers)
    assert res_save.status_code == 200
    saved = res_save.json()
    assert saved["exists"] is True
    assert saved["stage"] == "blueprint"
    assert saved["project_title"] == "Smart Campus Tutor AI"
    assert saved["xp"] == 650
    assert saved["state"]["blueprint"]["title"] == "Smart Campus Tutor AI"

    # Reload via GET verifies persistence
    res_reload = client.get("/api/journey", headers=auth_headers)
    assert res_reload.status_code == 200
    reloaded = res_reload.json()
    assert reloaded["exists"] is True
    assert reloaded["project_title"] == "Smart Campus Tutor AI"
    assert reloaded["state"]["xp"] == 650

    # Health endpoint reports user_journeys + synced student row
    health = client.get("/api/health").json()
    assert health["database"]["records"]["users"] == 1
    assert health["database"]["records"]["students"] == 1
    assert health["database"]["records"]["user_journeys"] == 1

    # Second user cannot see first user's journey
    user2 = client.post(
        "/api/auth/register",
        json={"email": "other@yaduk.dev", "password": "password123", "full_name": "Other"},
    ).json()
    headers2 = {"Authorization": f"Bearer {user2['access_token']}"}
    res_u2 = client.get("/api/journey", headers=headers2)
    assert res_u2.status_code == 200
    assert res_u2.json()["exists"] is False

    # Delete resets user 1's stored journey
    res_del = client.delete("/api/journey", headers=auth_headers)
    assert res_del.status_code == 200
    assert res_del.json()["deleted"] is True

    res_after = client.get("/api/journey", headers=auth_headers)
    assert res_after.json()["exists"] is False
